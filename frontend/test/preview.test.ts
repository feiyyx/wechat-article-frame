import {
	afterEach,
	beforeEach,
	expect,
	jest,
	test,
} from '@jest/globals';
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { createMemoryHistory } from 'vue-router';
import App from '../src/app';
import { createAppRouter } from '../src/router';
import PhonePreview from '../src/component/preview/phone-preview';
import RichTextEditor from '../src/component/editor/rich-text-editor';
import { useEditorDraftStore } from '../src/store/editor.store';
import { previewOpenStorageKey } from '../src/store/preview.store';
import { previewDocument, sanitizePreviewHtml } from '../src/component/preview/preview-document';
import { observePreviewImages } from '../src/component/preview/preview-images';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

jest.mock('../src/component/editor/rich-text-editor', () => {
	const { richTextEditorMock } = jest.requireActual<
		typeof import('./helpers/rich-text-editor-mock')
	>('./helpers/rich-text-editor-mock');
	return { __esModule: true, default: richTextEditorMock };
});

let wrapper: VueWrapper | undefined;
beforeEach(() => {
	window.localStorage.clear();
});
afterEach(() => {
	wrapper?.unmount();
	wrapper = undefined;
	window.localStorage.clear();
});

test('preview restores the reported paragraph alignment when only the span carries it', () => {
	const raw = readFileSync(resolve(__dirname, 'fixtures/browser-copied-heading.html'), 'utf8')
		.replace(/\bh2\b/g, 'p')
		.replaceAll('background-color: #191919;', '');
	const body = new DOMParser().parseFromString(sanitizePreviewHtml(raw), 'text/html').body;
	expect(body.querySelector('p')?.style.textAlign).toBe('center');
	expect(body.querySelector('span')?.style.color).toBe('rgb(228, 113, 152)');
	expect(body.querySelector('span')?.style.fontSize).toBe('24px');
});

test('publication titles sync to both previews and stay separate from body headings and templates', async () => {
	jest.spyOn(window, 'scrollTo').mockImplementation(() => {
	});
	const pinia = createPinia();
	const router = createAppRouter(createMemoryHistory());
	await router.push('/editor');
	await router.isReady();
	wrapper = mount(App, { global: { plugins: [pinia, router] } });
	const editor = wrapper.getComponent(RichTextEditor).vm;
	const initialBody = useEditorDraftStore(pinia).drafts.article;
	await wrapper.get('[name="document-title"]').setValue('写在《零之使魔》20周年纪念');
	await wrapper.get('[aria-controls="editor-preview-panel"]').trigger('click');
	expect(wrapper.getComponent(PhonePreview).props('title')).toBe('写在《零之使魔》20周年纪念');
	expect(wrapper.getComponent(RichTextEditor).vm).toBe(editor);
	expect(useEditorDraftStore(pinia).drafts.article).toBe(initialBody);
	await router.push('/preview');
	await flushPromises();
	expect(wrapper.getComponent(PhonePreview).props('title')).toBe('写在《零之使魔》20周年纪念');
	await router.push('/editor?kind=template');
	await flushPromises();
	await wrapper.get('[name="document-title"]').setValue('独立的模板标题');
	expect(wrapper.get('[role="switch"]').attributes('aria-checked')).toBe('true');
	expect(wrapper.getComponent(PhonePreview).props('title')).toBe('独立的模板标题');
	await router.push('/editor');
	await flushPromises();
	expect(wrapper.get<HTMLInputElement>('[name="document-title"]').element.value).toBe(
		'写在《零之使魔》20周年纪念',
	);
	await wrapper.get('[name="document-title"]').setValue('');
	expect(wrapper.getComponent(PhonePreview).props('title')).toBe('文章标题');
});

test('preview cleanup retains formatting and images while rejecting executable markup and controls', () => {
	const html = sanitizePreviewHtml(
		'<style>body{display:none}</style><script>alert(1)</script><p onclick="alert(1)" style="color:red;font-size:20px">正文</p><a href="javascript:alert(1)">链接</a><img src="data:image/png;base64,AAAA" onerror="alert(1)"><iframe srcdoc="unsafe"></iframe><input autofocus><p contenteditable="true">内容</p>',
	);
	const container = document.createElement('div');
	container.innerHTML = html;
	expect(container.querySelector('p')?.style.color).toBe('red');
	expect(container.querySelector('img')?.getAttribute('src')).toContain('data:image/png');
	expect(
		container.querySelector(
			'script,style,iframe,input,[onclick],[onerror],[contenteditable],a[href^="javascript:"]',
		),
	).toBeNull();
	expect(container.textContent).toContain('正文');
});

test('live content patches preserve the frame document and reading container', async () => {
	wrapper = mount(PhonePreview, {
		attachTo: document.body,
		props: { html: '<p>第一段</p>', title: '预览标题' },
		global: { plugins: [createPinia()] },
	});
	const frame = wrapper.get('iframe').element;
	if (!(frame instanceof HTMLIFrameElement)) {
		throw new Error('Missing phone iframe');
	}
	const doc = frame.contentDocument!;
	// jsdom does not parse srcdoc; construct the same static document for this DOM boundary check.
	doc.open();
	doc.write(previewDocument);
	doc.close();
	await wrapper.get('iframe').trigger('load');
	const reading = doc.querySelector('.reading-scroll')!;
	reading.scrollTop = 120;
	expect(doc.querySelector('.article-title')?.textContent).toBe('预览标题');
	await wrapper.setProps({ html: '<p>更新后的内容</p><a href="https://example.com">来源</a>' });
	expect(wrapper.get('iframe').element).toBe(frame);
	expect(doc.querySelector('.reading-scroll')).toBe(reading);
	expect(reading.scrollTop).toBe(120);
	expect(doc.querySelector('.article-body')?.textContent).toContain('更新后的内容');
	const literalTitle = '<img src=x onerror="alert(1)">只是标题文字';
	await wrapper.setProps({ title: literalTitle });
	expect(doc.querySelector('.article-title')?.textContent).toBe(literalTitle);
	expect(doc.querySelector('.article-title img')).toBeNull();
	const click = new MouseEvent('click', { bubbles: true, cancelable: true });
	doc.querySelector('a')!.dispatchEvent(click);
	expect(click.defaultPrevented).toBe(true);
});

test('failed preview images retain their sources and offer a text-only accessible retry without altering drafts', async () => {
	const source = 'https://example.com/unreadable.png';
	const original = `<p>正文<img src="${source}" alt="&lt;script&gt;alert(1)&lt;/script&gt;" style="width:240px;height:auto"></p>`;
	wrapper = mount(PhonePreview, {
		attachTo: document.body,
		props: { html: original, title: '加载失败预览' },
		global: { plugins: [createPinia()] },
	});
	const doc = wrapper.get<HTMLIFrameElement>('iframe').element.contentDocument!;
	doc.open();
	doc.write(previewDocument);
	doc.close();
	await wrapper.get('iframe').trigger('load');
	const body = doc.querySelector<HTMLElement>('.article-body')!;
	const image = body.querySelector('img')!;
	// The shared sanitizer removes malicious alt text; independently verify the failure view
	// remains inert even if an image's accessible description changes after rendering.
	image.setAttribute('alt', '<script>alert(1)</script>');
	image.dispatchEvent(new Event('error'));
	image.dispatchEvent(new Event('error'));
	expect(body.querySelectorAll('[role="status"]')).toHaveLength(1);
	expect(body.querySelector('[role="status"]')?.textContent).toContain('图片加载失败');
	expect(body.querySelector('[role="status"]')?.textContent).toContain(
		'外链图片依赖原站访问能力',
	);
	expect(body.querySelector('[role="status"]')?.textContent).toContain(
		'<script>alert(1)</script>',
	);
	expect(body.querySelector('script,[onerror],[onclick]')).toBeNull();
	expect(image.getAttribute('src')).toBe(source);
	expect(image.style.width).toBe('240px');
	expect(image.hasAttribute('data-wf-image-failed')).toBe(true);
	expect(wrapper.props()).toEqual(expect.objectContaining({ html: original }));
	await wrapper.setProps({ title: '更换标题' });
	expect(body.querySelector('img')).toBe(image);
	expect(body.querySelectorAll('[role="status"]')).toHaveLength(1);
	const retry = body.querySelector('button')!;
	expect(retry.textContent).toBe('重试加载');
	retry.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
	expect(body.querySelector('[role="status"]')).toBeNull();
	expect(image.hasAttribute('data-wf-image-failed')).toBe(false);
	expect(image.getAttribute('src')).toBe(source);
	image.dispatchEvent(new Event('error'));
	image.dispatchEvent(new Event('load'));
	expect(body.querySelector('[role="status"]')).toBeNull();
	image.dispatchEvent(new Event('error'));
	await wrapper.setProps({
		html: '<p>换图<img src="/api/images/11111111-1111-4111-8111-111111111111"></p>',
	});
	image.dispatchEvent(new Event('error'));
	expect(body.querySelector('[role="status"]')).toBeNull();
	const replacement = body.querySelector('img')!;
	replacement.dispatchEvent(new Event('error'));
	expect(body.querySelector('[role="status"]')?.textContent).toContain('检查或替换图片来源');
	expect(body.querySelector('[role="status"]')?.textContent).not.toContain('外链图片');
	wrapper.unmount();
	wrapper = undefined;
	expect(body.querySelector('[role="status"]')).toBeNull();
	replacement.dispatchEvent(new Event('error'));
	expect(body.querySelector('[role="status"]')).toBeNull();
});

test('image failure refresh clears changed sources and cached successes without waiting for a new load event', () => {
	const body = document.createElement('div');
	body.innerHTML = '<p><img src="https://example.com/failed.png" style="width:200px"></p>';
	const image = body.querySelector('img')!;
	let complete = false;
	let naturalWidth = 0;
	Object.defineProperties(image, {
		complete: {
			get: () => {
				return complete;
			},
		},
		naturalWidth: {
			get: () => {
				return naturalWidth;
			},
		},
	});
	const images = observePreviewImages(body);
	image.dispatchEvent(new Event('error'));
	const oldNotice = body.querySelector<HTMLElement>('.preview-image-failure')!;
	expect(oldNotice.contentEditable).toBe('false');
	image.setAttribute('src', '/api/images/11111111-1111-4111-8111-111111111111');
	images.refresh();
	expect(body.querySelector('.preview-image-failure')).toBeNull();
	expect(image.hasAttribute('data-wf-image-failed')).toBe(false);
	image.dispatchEvent(new Event('error'));
	expect(body.querySelector('.preview-image-failure')).not.toBe(oldNotice);
	expect(body.querySelector('.preview-image-failure')?.textContent).not.toContain('外链图片');
	complete = true;
	naturalWidth = 24;
	images.refresh();
	expect(body.querySelector('.preview-image-failure')).toBeNull();
	expect(image.style.width).toBe('200px');
	naturalWidth = 0;
	images.refresh();
	expect(body.querySelectorAll('.preview-image-failure')).toHaveLength(1);
	image.setAttribute('src', 'https://example.com/another-failed.png');
	// A replacement can fail before the next editor/preview scan runs.
	image.dispatchEvent(new Event('error'));
	expect(body.querySelectorAll('.preview-image-failure')).toHaveLength(1);
	expect(body.querySelector('.preview-image-failure')?.textContent).toContain('外链图片');
	image.remove();
	images.refresh();
	expect(body.querySelector('.preview-image-failure')).toBeNull();
	expect(image.hasAttribute('data-wf-image-failed')).toBe(false);
	images.release();
});

test('editor failure notices keep accessible labels and retries without adding wordcount text', () => {
	const source = 'https://example.com/unavailable.png';
	const body = document.createElement('div');
	body.innerHTML = `<p>正文<img src="${source}" alt="图片说明">之后</p>`;
	const image = body.querySelector('img')!;
	const originalText = body.textContent;
	const images = observePreviewImages(body, { editor: true });
	image.dispatchEvent(new Event('error'));
	const notice = body.querySelector<HTMLElement>('.preview-image-failure')!;
	expect(notice.textContent).toBe('');
	expect(notice.getAttribute('data-mce-bogus')).toBe('all');
	expect(notice.contentEditable).toBe('false');
	expect(notice.getAttribute('aria-label')).toContain('图片加载失败：图片说明');
	expect(notice.getAttribute('aria-label')).toContain('外链图片依赖原站访问能力');
	expect(notice.getAttribute('data-image-error')).toBe(notice.getAttribute('aria-label'));
	const button = notice.querySelector('button')!;
	expect(button.getAttribute('aria-label')).toBe('重试加载');
	expect(button.textContent).toBe('');
	const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
	let countedText = '';
	while (walker.nextNode()) {
		countedText += walker.currentNode.textContent;
	}
	expect(countedText).toBe(originalText);
	expect(body.textContent).toBe(originalText);
	button.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
	expect(body.querySelector('.preview-image-failure')).toBeNull();
	expect(image.hasAttribute('data-wf-image-failed')).toBe(false);
	expect(image.getAttribute('src')).toBe(source);
	image.dispatchEvent(new Event('error'));
	expect(body.querySelector('.preview-image-failure')?.textContent).toBe('');
	images.release();
	expect(body.querySelector('.preview-image-failure')).toBeNull();
});

test('preview native selection copies only the body, keeps displayed images and releases handlers on unmount', async () => {
	wrapper = mount(PhonePreview, {
		attachTo: document.body,
		props: {
			html: '<p style="color:red">之前<img src="/private-image">之后</p>',
			title: '预览专用标题',
		},
		global: { plugins: [createPinia()] },
	});
	const frame = wrapper.get<HTMLIFrameElement>('iframe').element;
	const doc = frame.contentDocument!;
	doc.open();
	doc.write(previewDocument);
	doc.close();
	await wrapper.get('iframe').trigger('load');
	doc.querySelector('img')!.dispatchEvent(new Event('error'));
	expect(doc.querySelector('.preview-image-failure')?.textContent).toContain('图片加载失败');
	const range = doc.createRange();
	range.selectNodeContents(doc.querySelector('.reading-scroll')!);
	doc.getSelection()!.removeAllRanges();
	doc.getSelection()!.addRange(range);
	const data = new Map<string, string>();
	const copy = () => {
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
		doc.dispatchEvent(event);
		return event;
	};
	expect(copy().defaultPrevented).toBe(true);
	expect(data.get('text/plain')).toBe('之前[图片]之后');
	expect(data.get('text/html')).not.toMatch(
		/<img|private-image|预览专用标题|预览示意|当前草稿|图片加载失败|重试加载/,
	);
	expect(data.get('text/html')).toContain('color: red');
	expect(doc.querySelector('.article-body img')?.getAttribute('src')).toBe('/private-image');
	await wrapper.vm.$nextTick();
	expect(wrapper.text()).toContain('1 张图片已替换为 [图片]');
	wrapper.unmount();
	wrapper = undefined;
	data.clear();
	expect(copy().defaultPrevented).toBe(false);
	expect(data.size).toBe(0);
});

test('adding a title to an existing session preserves its body draft', async () => {
	jest.spyOn(window, 'scrollTo').mockImplementation(() => {
	});
	const pinia = createPinia();
	const draft = useEditorDraftStore(pinia);
	draft.update('article', '<p>已写好的正文</p>');
	Reflect.deleteProperty(draft.$state, 'titles');
	const router = createAppRouter(createMemoryHistory());
	await router.push('/editor');
	await router.isReady();
	wrapper = mount(App, { global: { plugins: [pinia, router] } });
	await wrapper.get('[name="document-title"]').setValue('补充标题');
	expect(draft.$state.titles.article).toBe('补充标题');
	expect(draft.drafts.article).toBe('<p>已写好的正文</p>');
});

test('split preview follows edits, changes device, and closes without remounting the editor', async () => {
	jest.spyOn(window, 'scrollTo').mockImplementation(() => {
	});
	const pinia = createPinia();
	const router = createAppRouter(createMemoryHistory());
	await router.push('/editor');
	await router.isReady();
	wrapper = mount(App, { global: { plugins: [pinia, router] } });
	const editor = wrapper.getComponent(RichTextEditor).vm;
	await wrapper.get('[aria-controls="editor-preview-panel"]').trigger('click');
	expect(wrapper.getComponent(PhonePreview).props('html')).toContain('开始写下');
	wrapper.getComponent(RichTextEditor).vm.$emit('update:modelValue', '<p>未保存的草稿</p>');
	await flushPromises();
	expect(wrapper.getComponent(PhonePreview).props('html')).toBe('<p>未保存的草稿</p>');
	await wrapper.get('select').setValue('iphone-16-pro-max');
	expect(wrapper.get('iframe').attributes('width')).toBe('440');
	expect(wrapper.get('iframe').attributes('height')).toBe('956');
	await wrapper.get('[aria-controls="editor-preview-panel"]').trigger('click');
	expect(wrapper.find('iframe').exists()).toBe(false);
	expect(wrapper.getComponent(RichTextEditor).vm).toBe(editor);
	expect(useEditorDraftStore(pinia).drafts.article).toBe('<p>未保存的草稿</p>');
	await router.push('/preview');
	await flushPromises();
	expect(wrapper.getComponent(PhonePreview).props('html')).toBe('<p>未保存的草稿</p>');
	expect(wrapper.get('iframe').attributes('width')).toBe('440');
	await wrapper.get('.preview-edit-link').trigger('click');
	await flushPromises();
	expect(wrapper.getComponent(RichTextEditor).props('modelValue')).toBe('<p>未保存的草稿</p>');
});

test('the preview switch defaults off and restores the last choice after a fresh app mount', async () => {
	jest.spyOn(window, 'scrollTo').mockImplementation(() => {
	});
	async function open(path: string) {
		wrapper?.unmount();
		const router = createAppRouter(createMemoryHistory());
		await router.push(path);
		await router.isReady();
		wrapper = mount(App, { global: { plugins: [createPinia(), router] } });
		return wrapper;
	}
	let view = await open('/editor');
	expect(view.get('[role="switch"]').attributes('aria-checked')).toBe('false');
	expect(view.find('#editor-preview-panel').exists()).toBe(false);
	expect(window.localStorage.getItem(previewOpenStorageKey)).toBeNull();
	await view.get('[role="switch"]').trigger('click');
	expect(window.localStorage.getItem(previewOpenStorageKey)).toBe('true');
	view = await open('/editor?kind=template');
	expect(view.get('[role="switch"]').attributes('aria-checked')).toBe('true');
	expect(view.find('#editor-preview-panel').exists()).toBe(true);
	await view.get('[role="switch"]').trigger('click');
	expect(window.localStorage.getItem(previewOpenStorageKey)).toBe('false');
	view = await open('/editor');
	expect(view.get('[role="switch"]').attributes('aria-checked')).toBe('false');
	expect(view.find('#editor-preview-panel').exists()).toBe(false);
});

test('blocked browser storage still allows toggling the preview without losing the draft', async () => {
	jest.spyOn(window, 'scrollTo').mockImplementation(() => {
	});
	for (const method of ['getItem', 'setItem'] as const) {
		jest.spyOn(Storage.prototype, method).mockImplementation(() => {
			throw new DOMException('Storage blocked', 'SecurityError');
		});
	}
	const pinia = createPinia();
	const router = createAppRouter(createMemoryHistory());
	await router.push('/editor');
	await router.isReady();
	wrapper = mount(App, { global: { plugins: [pinia, router] } });
	const editor = wrapper.getComponent(RichTextEditor).vm;
	const draft = useEditorDraftStore(pinia).drafts.article;
	expect(wrapper.get('[role="switch"]').attributes('aria-checked')).toBe('false');
	await wrapper.get('[role="switch"]').trigger('click');
	expect(wrapper.find('#editor-preview-panel').exists()).toBe(true);
	await wrapper.get('[role="switch"]').trigger('click');
	expect(wrapper.find('#editor-preview-panel').exists()).toBe(false);
	expect(wrapper.getComponent(RichTextEditor).vm).toBe(editor);
	expect(useEditorDraftStore(pinia).drafts.article).toBe(draft);
});

test('T04 ten metadata edits do not re-sanitize the long body or replace its images', async () => {
	const module = await import('../src/component/preview/preview-document');
	const clean = jest.spyOn(module, 'sanitizePreviewHtml');
	const html =
		'<p>长文段落</p>'.repeat(100) +
		'<p>' +
		'图文'.repeat(10000) +
		'</p>' +
		'<p><img src="/api/images/test"></p>'.repeat(30);
	wrapper = mount(PhonePreview, {
		attachTo: document.body,
		props: { html },
		global: { plugins: [createPinia()] },
	});
	const iframe = wrapper.get<HTMLIFrameElement>('iframe');
	const doc = iframe.element.contentDocument!;
	doc.open();
	doc.write(previewDocument);
	doc.close();
	await iframe.trigger('load');
	await flushPromises();
	const first = doc.querySelector('img');
	const reader = doc.querySelector('.reading-scroll')!;
	reader.scrollTop = 187;
	clean.mockClear();
	for (let i = 0; i < 10; i++) {
		await wrapper.setProps({ author: `作者 ${i}`, date: `2026-01-${i + 10}` });
	}
	expect(clean).not.toHaveBeenCalled();
	expect(doc.querySelector('.article-author')?.textContent).toBe('作者 9');
	expect(doc.querySelector('img')).toBe(first);
	expect(reader.scrollTop).toBe(187);
	await wrapper.setProps({ html: '<p>下一稿</p><script>ignore()</script>' });
	expect(clean).toHaveBeenCalledTimes(1);
	expect(doc.querySelector('.article-body')?.innerHTML).toBe('<p>下一稿</p>');
});
