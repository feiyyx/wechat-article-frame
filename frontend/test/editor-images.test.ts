import {
	afterEach,
	expect,
	jest,
	test,
} from '@jest/globals';
import { defineComponent, nextTick, ref } from 'vue';
import { createPinia } from 'pinia';
import { mount, type VueWrapper } from '@vue/test-utils';
import type { Editor } from 'tinymce';
import { useEditorImages } from '../src/component/editor/editor-images.store';
import { useImageStore } from '../src/store/image.store';
import { createEditorOptions } from '../src/component/editor/editor-options';

let wrapper: VueWrapper | undefined;
afterEach(() => {
	wrapper?.unmount();
	wrapper = undefined;
});
test('managed file previews bypass TinyMCE scanning and upload completion replaces only still-present images', async () => {
	Object.defineProperty(URL, 'createObjectURL', {
		configurable: true,
		value: jest.fn(() => {
			return 'blob:http://localhost/managed';
		}),
	});
	Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: jest.fn() });
	const pinia = createPinia();
	const images = useImageStore(pinia);
	const task = images.add('article', new Blob(['file bytes']), '图片.png');
	const body = document.createElement('div');
	body.innerHTML = `<p>输入保留<img src="${task.src}" style="width:50%"><img src="https://example.com/external.png"></p>`;
	const html = ref(body.innerHTML);
	let filter!: (image: HTMLImageElement) => boolean;
	const editor = {
		initialized: true,
		removed: false,
		editorUpload: {
			addFilter: (value: typeof filter) => {
				filter = value;
			},
		},
		undoManager: {
			ignore: (fn: () => void) => {
				return fn();
			},
		},
		getBody: () => {
			return body;
		},
		getContent: () => {
			return body.innerHTML;
		},
		dom: {
			setAttrib: (element: Element, name: string, value: string) => {
				return element.setAttribute(name, value);
			},
		},
		nodeChanged: jest.fn(),
		dispatch: jest.fn(),
		on: jest.fn(),
	} as unknown as Editor;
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
				controls.hooks.setup?.(editor);
				return () => {
					return null;
				};
			},
		}),
		{ global: { plugins: [pinia] } },
	);
	expect(filter(body.querySelector('img')!)).toBe(false);
	expect(filter(body.querySelectorAll('img')[1]!)).toBe(false);
	const id = '00000000-0000-4000-8000-000000000901';
	task.resource = {
		formatVersion: 1,
		type: 'image',
		id,
		path: `images/${id}.png`,
		mime: 'image/png',
		width: 1,
		height: 1,
		frames: 1,
		size: 1,
		createdAt: '2026-10-13T00:00:00.000Z',
	};
	task.status = 'success';
	await nextTick();
	expect(body.querySelector('img')?.getAttribute('src')).toBe(`/api/images/${id}`);
	expect(body.querySelector('img')?.style.width).toBe('50%');
	expect(html.value).toContain('输入保留');
	expect(html.value).toContain('https://example.com/external.png');
	body.querySelector('img')!.remove();
	html.value = body.innerHTML;
	await nextTick();
	expect(body.querySelectorAll('img')).toHaveLength(1);
	expect(html.value).not.toContain(`/api/images/${id}`);
	expect(createEditorOptions().automatic_uploads).toBe(false);
});
