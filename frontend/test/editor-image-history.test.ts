import {
	afterEach,
	beforeEach,
	expect,
	jest,
	test,
} from '@jest/globals';
import { defineComponent, nextTick, ref } from 'vue';
import { createPinia, setActivePinia } from 'pinia';
import { mount, type VueWrapper } from '@vue/test-utils';
import type { Editor, Events } from 'tinymce';
import { createEditorOptions } from '../src/component/editor/editor-options';
import { useEditorImages } from '../src/component/editor/editor-images.store';
import { resolveImageImport } from '../src/component/editor/image-imports';
import { useImageStore } from '../src/store/image.store';
import { imageUrl, type ImageResource } from '../../backend/app/lib/image-policy';

type HistoryLevel = Editor['undoManager']['data'][number];
type BeforeContent = Events.BeforeSetContentEvent;
const resourceId = '00000000-0000-4000-8000-000000000811';
const resource: ImageResource = {
	formatVersion: 1,
	type: 'image',
	id: resourceId,
	path: `images/${resourceId}.png`,
	mime: 'image/png',
	size: 64,
	width: 32,
	height: 24,
	frames: 1,
	createdAt: '2026-10-13T00:00:00.000Z',
};
let wrapper: VueWrapper | undefined;
beforeEach(() => {
	setActivePinia(createPinia());
	Object.defineProperty(URL, 'createObjectURL', {
		configurable: true,
		value: jest.fn(() => {
			return 'blob:http://localhost/history-image';
		}),
	});
	Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: jest.fn() });
});
afterEach(() => {
	wrapper?.unmount();
	wrapper = undefined;
});

function complete(content: string): HistoryLevel {
	return {
		type: 'complete',
		content,
		fragments: null,
		bookmark: { start: [0] },
		beforeBookmark: null,
	};
}
function fragmented(fragments: string[]): HistoryLevel {
	return {
		type: 'fragmented',
		content: '',
		fragments,
		bookmark: { start: [0] },
		beforeBookmark: null,
	};
}
function beforeSetContent(levels: HistoryLevel[], prepareContent?: (html: string) => string) {
	const handlers = new Map<string, (event: BeforeContent) => unknown>();
	// Only setup's registration surfaces are needed; their signatures and history
	// records remain typed, while the unused Editor APIs stay outside this fixture.
	const editor = {
		ui: {
			registry: {
				addMenuButton: jest.fn<Editor['ui']['registry']['addMenuButton']>(),
			},
		},
		undoManager: { data: levels } satisfies Pick<Editor['undoManager'], 'data'>,
		on(name: string, handler: (event: BeforeContent) => unknown) {
			handlers.set(name, handler);
		},
	};
	const options = createEditorOptions(undefined, undefined, undefined, undefined, {
		prepareContent,
	});
	options.setup?.(editor as unknown as Editor);
	const handler = handlers.get('BeforeSetContent')!;
	return (content: string, format = 'raw') => {
		const event: BeforeContent = { content, format, set: true };
		handler(event);
		return new DOMParser().parseFromString(event.content, 'text/html').body;
	};
}

test.each(['complete', 'fragmented'] as const)(
	'a matching sanitized %s undo layer preserves cache attributes while resolving the stable image source',
	(type) => {
		const images = useImageStore();
		const task = images.add('article', new Blob(['image bytes']), '历史图片.png');
		task.resource = resource;
		task.status = 'success';
		images.register('article', resource);
		const pastedSource = `https://example.com/pasted.png#wf-image-import=${resourceId}`;
		resolveImageImport(images.article, pastedSource, task.src);
		const fragments = [
			'<p>撤销前正文</p>',
			`<p><img src="${pastedSource}" data-mce-src="${pastedSource}" style="width:50%" alt="历史图片"></p>`,
		];
		const content = fragments.join('');
		const prepare = jest.fn((html: string) => {
			return images.normalize('article', html);
		});
		const level = type === 'complete' ? complete(content) : fragmented(fragments);
		const load = beforeSetContent([level], prepare);
		const body = load(content);
		expect(prepare).toHaveBeenCalledWith(content);
		expect(body.querySelector('img')?.getAttribute('src')).toBe(imageUrl(resourceId));
		expect(body.querySelector('img')?.getAttribute('data-mce-src')).toBe(imageUrl(resourceId));
		expect(body.querySelector('img')?.style.width).toBe('50%');
		expect(body.querySelector('img')?.alt).toBe('历史图片');
		expect(body.textContent).toBe('撤销前正文');
	},
);

test('matching history HTML still takes the strict sanitizer path when its format is not raw', () => {
	const content =
		'<p>已有正文<img src="https://example.com/image.png" data-mce-src="https://example.com/image.png"></p>';
	const body = beforeSetContent([complete(content)])(content, 'html');
	expect(body.querySelector('img')?.getAttribute('src')).toBe('https://example.com/image.png');
	expect(body.querySelector('[data-mce-src]')).toBeNull();
	expect(body.textContent).toBe('已有正文');
});

test.each(['<script>alert(1)</script>', ' '] as const)(
	'unmatched raw input is cleaned even when it differs from history only by %s',
	(addition) => {
		const original =
			'<p>已清理的正文<img src="https://example.com/image.png" data-mce-src="https://example.com/image.png"></p>';
		const body = beforeSetContent([complete(original)])(original + addition);
		expect(body.querySelector('script,[data-mce-src]')).toBeNull();
		expect(body.querySelector('img')?.getAttribute('src')).toBe(
			'https://example.com/image.png',
		);
		expect(body.textContent?.trim()).toBe('已清理的正文');
	},
);

test('unmatched raw HTML cannot use forged bookmark or cache attributes to bypass dangerous content cleanup', () => {
	const content =
		'<span id="mce_marker" data-mce-type="bookmark">&#xFEFF;</span><p onclick="alert(1)" style="color:red;background-image:url(javascript:alert(2))">安全正文<img src="javascript:alert(3)" alt="坏图"><img src="https://example.com/safe.png" data-mce-src="javascript:alert(4)" data-mce-style="background-image:url(javascript:alert(5))" onerror="alert(6)"><a href="javascript:alert(7)">链接文字</a></p><script>alert(8)</script><style>body{display:none}</style>';
	const prepare = jest.fn((html: string) => {
		return html;
	});
	const body = beforeSetContent([complete('<p>真实历史正文</p>')], prepare)(content);
	expect(
		body.querySelector('script,style,[id],[data-mce-type],[data-mce-src],[data-mce-style]'),
	).toBeNull();
	expect(
		body.querySelector('[onclick],[onerror],[href^="javascript:"],[src^="javascript:"]'),
	).toBeNull();
	expect(body.querySelector('img')?.getAttribute('src')).toBe('https://example.com/safe.png');
	expect(body.innerHTML).not.toMatch(/javascript:|background-image|alert\(/i);
	expect(body.textContent).toContain('安全正文');
	expect(body.textContent).toContain('链接文字');
	expect(prepare).toHaveBeenCalledTimes(1);
	expect(prepare.mock.calls[0]![0]).not.toMatch(
		/data-mce|onclick|onerror|javascript:|<script|<style/i,
	);
});

test('upload completion normalizes repeated image references in complete and fragmented history without creating a user undo layer', async () => {
	const pinia = createPinia();
	const images = useImageStore(pinia);
	const task = images.add('article', new Blob(['image bytes']), '重复历史图.png');
	const first = `<p>图一<img src="${task.src}" data-mce-src="${task.src}" style="width:45%"></p>`;
	const second = `<p>图二<img src="${task.src}" data-mce-src="${task.src}" style="width:65%"></p>`;
	const levels = [complete(first + second), fragmented([first, second])];
	const body = document.createElement('div');
	body.innerHTML = first + second;
	const html = ref(body.innerHTML);
	let ignored = false;
	const notifications: Array<{ name: string; ignored: boolean }> = [];
	const editor = {
		initialized: true,
		removed: false,
		editorUpload: { addFilter: jest.fn() },
		undoManager: {
			data: levels,
			ignore(callback: () => void) {
				ignored = true;
				try {
					callback();
				} finally {
					ignored = false;
				}
			},
		},
		getBody() {
			return body;
		},
		getContent() {
			return body.innerHTML;
		},
		dom: {
			setAttrib(element: Element, name: string, value: string) {
				element.setAttribute(name, value);
			},
		},
		nodeChanged: jest.fn(),
		dispatch(name: string) {
			notifications.push({ name, ignored });
		},
		on: jest.fn(),
	};
	wrapper = mount(
		defineComponent({
			setup() {
				const controls = useEditorImages(
					() => {
						return 'article';
					},
					() => {
						return html.value;
					},
					(value) => {
						html.value = value;
					},
					() => {
						return false;
					},
				);
				controls.bind(editor as unknown as Editor);
				return () => {
					return null;
				};
			},
		}),
		{ global: { plugins: [pinia] } },
	);
	task.resource = resource;
	task.status = 'success';
	images.register('article', resource);
	await nextTick();
	expect(levels).toHaveLength(2);
	for (const level of levels) {
		const content = level.type === 'complete' ? level.content : level.fragments.join('');
		const saved = new DOMParser().parseFromString(content, 'text/html');
		expect(saved.querySelectorAll('img')).toHaveLength(2);
		for (const image of saved.querySelectorAll('img')) {
			expect(image.getAttribute('src')).toBe(imageUrl(resourceId));
			expect(image.getAttribute('data-mce-src')).toBe(imageUrl(resourceId));
		}
		expect(saved.querySelectorAll('img')[0]!.style.width).toBe('45%');
		expect(saved.querySelectorAll('img')[1]!.style.width).toBe('65%');
	}
	expect(body.querySelectorAll('img')).toHaveLength(2);
	expect(html.value).not.toContain(task.src);
	expect(notifications).toEqual([{ name: 'change', ignored: true }]);
});
