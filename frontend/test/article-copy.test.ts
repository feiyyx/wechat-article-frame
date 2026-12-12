import {
	afterEach,
	beforeEach,
	expect,
	jest,
	test,
} from '@jest/globals';
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils';
import { defineComponent, h, ref } from 'vue';
import ArticleCopy from '../src/component/editor/article-copy';
import { useArticleCopy, useCopySession } from '../src/component/editor/article-copy.store';
import { copyEventBody } from '../src/component/editor/copy-clipboard';
import { prepareArticleClipboard } from '../src/component/editor/article-output';

const originals = {
	secure: Object.getOwnPropertyDescriptor(window, 'isSecureContext'),
	clipboard: Object.getOwnPropertyDescriptor(navigator, 'clipboard'),
	item: Object.getOwnPropertyDescriptor(window, 'ClipboardItem'),
};
class TestClipboardItem {
	constructor(public data: Record<string, Blob>) {
	}
}
const write = jest.fn<(items: TestClipboardItem[]) => Promise<void>>();
let wrapper: VueWrapper | undefined;
const source = ref('');

beforeEach(() => {
	source.value = '<p style="color:red">之前<img src="/private-image">之后</p>';
	write.mockReset().mockResolvedValue();
	Object.defineProperty(window, 'isSecureContext', { configurable: true, value: true });
	Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { write } });
	Object.defineProperty(window, 'ClipboardItem', {
		configurable: true,
		value: TestClipboardItem,
	});
});
afterEach(() => {
	wrapper?.unmount();
	wrapper = undefined;
	for (const [object, key, original] of [
		[window, 'isSecureContext', originals.secure],
		[navigator, 'clipboard', originals.clipboard],
		[window, 'ClipboardItem', originals.item],
	] as const) {
		if (original) {
			Object.defineProperty(object, key, original);
		} else {
			Reflect.deleteProperty(object, key);
		}
	}
	document.getSelection()?.removeAllRanges();
});

function renderCopy() {
	wrapper = mount(
		defineComponent({
			setup() {
				const state = useArticleCopy(() => {
					return source.value;
				});
				return () => {
					return h(ArticleCopy, { state });
				};
			},
		}),
		{ attachTo: document.body },
	);
	return wrapper;
}
async function blobText(blob: Blob) {
	return new Promise<string>((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => {
			resolve(String(reader.result));
		};
		reader.onerror = reject;
		reader.readAsText(blob);
	});
}

test('formatted copy writes only HTML and plain text and reports success after the promise resolves', async () => {
	let finish: (() => void) | undefined;
	write.mockImplementation(() => {
		return new Promise<void>((resolve) => {
			finish = resolve;
		});
	});
	const view = renderCopy();
	await view.get('button').trigger('click');
	expect(view.text()).not.toContain('已复制');
	expect(view.get('button').attributes('disabled')).toBeDefined();
	const data = write.mock.calls[0]![0][0]!.data;
	expect(Object.keys(data)).toEqual(['text/html', 'text/plain']);
	expect(await blobText(data['text/html']!)).not.toMatch(/<img|private-image/);
	expect(await blobText(data['text/plain']!)).toBe('之前[图片]之后');
	finish!();
	await flushPromises();
	expect(view.text()).toContain('1 张图片已替换为 [图片]');
	expect(source.value).toContain('<img');
});

test.each([
	['insecure', '当前地址无法自动复制'],
	['unsupported', '浏览器不支持带格式复制'],
	['permission', '浏览器拒绝了剪贴板权限'],
	['failure', '复制失败'],
])(
	'%s copy failure exposes a safe manual HTML and plain text fallback',
	async (reason, expected) => {
		if (reason === 'insecure') {
			Object.defineProperty(window, 'isSecureContext', { configurable: true, value: false });
		} else if (reason === 'unsupported') {
			Reflect.deleteProperty(window, 'ClipboardItem');
		} else {
			write.mockRejectedValue(
				reason === 'permission'
					? new DOMException('denied', 'NotAllowedError')
					: new Error('private error'),
			);
		}
		const view = renderCopy();
		await view.get('button').trigger('click');
		await flushPromises();
		expect(view.get('[role="alert"]').text()).toContain(expected);
		expect(view.text()).not.toContain('已复制正文');
		expect(view.get('.article-copy-body').html()).not.toMatch(/<img|private-image/);
		expect(view.get<HTMLTextAreaElement>('textarea').element.value).toBe('之前[图片]之后');
		await view.get('textarea').trigger('focus');
		expect(view.get<HTMLTextAreaElement>('textarea').element.selectionEnd).toBe(
			'之前[图片]之后'.length,
		);
		expect(source.value).toContain('<img');
	},
);

test('manual selection uses the converted snapshot, and the panel remains stable during copy', async () => {
	write.mockRejectedValue(new DOMException('denied', 'NotAllowedError'));
	const view = renderCopy();
	await view.get('button').trigger('click');
	await flushPromises();
	await view.get('.article-copy-manual button').trigger('click');
	expect(document.getSelection()?.toString()).toBe('之前[图片]之后');
	const manual = view.get('.article-copy-body').element;
	const data = new Map<string, string>();
	const event = new Event('copy', { bubbles: true, cancelable: true });
	Object.defineProperty(event, 'clipboardData', {
		value: {
			clearData: () => {
				data.clear();
			},
			setData: (type: string, value: string) => {
				data.set(type, value);
			},
		},
	});
	manual.dispatchEvent(event);
	await flushPromises();
	expect(event.defaultPrevented).toBe(true);
	expect(data.get('text/plain')).toBe('之前[图片]之后');
	expect(data.get('text/html')).not.toMatch(/<img|private-image/);
	expect(view.get('.article-copy-body').element).toBe(manual);
	// Selecting the whole panel writes the prepared body once, without a second shell.
	expect(data.get('text/html')?.match(/data-wf-clipboard/g)).toHaveLength(1);
	expect(view.text()).toContain('已复制准备好的正文');
});

test('manual copy is available without permission requests and excludes image resources', async () => {
	const view = renderCopy();
	await view.get('.article-copy-actions button:nth-child(2)').trigger('click');
	expect(write).not.toHaveBeenCalled();
	expect(view.text()).not.toContain('已复制');
	expect(view.get<HTMLTextAreaElement>('textarea').element.value).toBe('之前[图片]之后');
	expect(view.get('.article-copy-body').html()).not.toMatch(/<img|private-image/);
	source.value = '<p>新正文</p>';
	await view.vm.$nextTick();
	expect(view.find('.article-copy-manual').exists()).toBe(false);
});

test('changed drafts and disposed components cannot receive a stale async copy success', async () => {
	let finish: (() => void) | undefined;
	write.mockImplementation(() => {
		return new Promise<void>((resolve) => {
			finish = resolve;
		});
	});
	const view = renderCopy();
	await view.get('button').trigger('click');
	source.value = '<p>后来修改</p>';
	finish!();
	await flushPromises();
	expect(view.text()).not.toContain('已复制正文');
	await view.get('button').trigger('click');
	view.unmount();
	wrapper = undefined;
	finish!();
	await flushPromises();
	expect(source.value).toBe('<p>后来修改</p>');
});

test('unwritable native clipboard always cancels the original image copy and offers a placeholder snapshot', () => {
	const preventDefault = jest.fn();
	const clearData = jest.fn(() => {
		throw new Error('unwritable');
	});
	const result = copyEventBody(
		{ preventDefault, clipboardData: { clearData } } as unknown as ClipboardEvent,
		prepareArticleClipboard(source.value),
	);
	expect(preventDefault).toHaveBeenCalled();
	expect(result.error).toContain('浏览器未允许');
	expect(result.body.text).toBe('之前[图片]之后');
	expect(result.body.html).not.toContain('<img');
});

test('F01 counts placements in the full snapshot separately from literal text and reused resources', async () => {
	const a = '<img src="/api/images/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" alt="首图">';
	const b = '<img src="/api/images/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" alt="步骤截图">';
	source.value = `<p>教程中用 [图片] 表示插图。</p><p>开篇${a}</p><p>步骤${b}</p><p>结尾${a}</p>`;
	const view = renderCopy();
	await view.get('button').trigger('click');
	await flushPromises();
	const rows = view.findAll('.copy-placements li');
	expect(rows).toHaveLength(3);
	expect(
		rows.map((row) => {
			return row.get('strong').text();
		}),
	).toEqual(['[首图]', '[步骤截图]', '[首图]']);
	expect(rows[2]!.text()).toContain('结尾');
	for (const data of Object.values(write.mock.calls[0]![0][0]!.data)) {
		const text = await blobText(data);
		expect(text.match(/\[图片\]/g)).toHaveLength(4);
		expect(text).not.toMatch(/\/api\/images|首图|步骤截图/);
	}
	source.value = '<p>没有图片</p>';
	await view.get('button').trigger('click');
	await flushPromises();
	expect(view.find('.copy-placements').exists()).toBe(false);
});

test('F03 keeps previous progress until a new full copy succeeds across both surfaces', async () => {
	const identity = ref('one');
	wrapper = mount(
		defineComponent({
			setup() {
				const session = useCopySession(
					() => {
						return source.value;
					},
					() => {
						return identity.value;
					},
				);
				const main = useArticleCopy(() => {
						return source.value;
					}, session),
					preview = useArticleCopy(() => {
						return source.value;
					}, session);
				return () => {
					return h('div', [
						h(ArticleCopy, { state: main }),
						h(ArticleCopy, { state: preview }),
					]);
				};
			},
		}),
	);
	const [main, preview] = wrapper.findAll('.article-copy');
	await main!.get('button').trigger('click');
	await flushPromises();
	await main!.get('input').setValue(true);
	expect(preview!.text()).toContain('已核对 1');
	source.value = '<img src="/new">' + source.value;
	await flushPromises();
	expect(main!.text()).toContain('正文已变更');
	write.mockRejectedValueOnce(new DOMException('denied', 'NotAllowedError'));
	await preview!.get('button').trigger('click');
	await flushPromises();
	expect(main!.text()).toContain('等待手动复制');
	expect(preview!.text()).toContain('已核对 1');
	await preview!.get('button').trigger('click');
	await flushPromises();
	expect(main!.text()).toContain('查看 2 处配图');
	expect(main!.text()).toContain('已核对 0');
	expect(main!.text()).not.toContain('正文已变更');
	identity.value = 'two';
	await flushPromises();
	expect(wrapper.find('.copy-placements').exists()).toBe(false);
});
