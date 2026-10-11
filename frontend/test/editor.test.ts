import {
	afterEach,
	expect,
	jest,
	test,
} from '@jest/globals';
import { mount, type VueWrapper } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import RichTextEditor from '../src/component/editor/rich-text-editor';
import TinyEditor from '@tinymce/tinymce-vue';
import { useEditorDraftStore } from '../src/store/editor.store';
import EditorCompatibilityPage from '../src/page/editor-compat/editor-compat';

jest.mock('@tinymce/tinymce-vue', () => {
	return {
		__esModule: true,
		default: {
			name: 'TinyEditor',
			props: [
				'init',
				'modelValue',
				'readonly',
				'licenseKey',
				'tinymceScriptSrc',
				'modelEvents',
			],
			render: () => {
				return null;
			},
		},
	};
});

let wrapper: VueWrapper | undefined;
afterEach(() => {
	wrapper?.unmount();
	wrapper = undefined;
	jest.useRealTimers();
});

test('content and readonly updates retain the same editor component and init options', async () => {
	wrapper = mount(RichTextEditor, { props: { modelValue: '<p>初始内容</p>' } });
	const adapter = wrapper.getComponent(TinyEditor);
	const instance = adapter.vm;
	const options = adapter.props('init');
	await wrapper.setProps({ modelValue: '<p>修改后的内容</p>', readonly: true });
	expect(wrapper.getComponent(TinyEditor).vm).toBe(instance);
	expect(adapter.props('init')).toBe(options);
	expect(adapter.props('modelValue')).toBe('<p>修改后的内容</p>');
	expect(adapter.props('readonly')).toBe(true);
	expect(adapter.props('tinymceScriptSrc')).toBe('/assets/tinymce/tinymce.min.js');
	expect(adapter.props('licenseKey')).toBe('gpl');
});

test('adapter content events reach the parent model and readiness clears loading', async () => {
	wrapper = mount(RichTextEditor);
	const adapter = wrapper.getComponent(TinyEditor);
	adapter.vm.$emit('update:modelValue', '<p>中文输入</p>');
	adapter.vm.$emit(
		'init',
		{},
		{
			id: 'ready-editor',
			getContent: () => {
				return '';
			},
		},
	);
	await wrapper.vm.$nextTick();
	expect(wrapper.emitted('update:modelValue')).toEqual([['<p>中文输入</p>']]);
	expect(wrapper.emitted('ready')).toHaveLength(1);
	expect(wrapper.attributes('aria-busy')).toBe('false');
});

test('a load completed before initialization restores editing without remounting', async () => {
	wrapper = mount(RichTextEditor, { props: { readonly: true } });
	const adapter = wrapper.getComponent(TinyEditor);
	const instance = adapter.vm;
	await wrapper.setProps({ readonly: false, modelValue: '<p>读取完成</p>' });
	const setMode = jest.fn();
	adapter.vm.$emit(
		'init',
		{},
		{
			mode: { set: setMode },
			getContent: () => {
				return '<p>读取完成</p>';
			},
		},
	);
	await wrapper.vm.$nextTick();
	expect(setMode).toHaveBeenCalledWith('design');
	expect(adapter.vm).toBe(instance);
	expect(wrapper.emitted('update:modelValue')).toBeUndefined();
});

test('failed load reports an error and unmount clears startup timers', async () => {
	jest.useFakeTimers();
	wrapper = mount(RichTextEditor);
	await jest.advanceTimersByTimeAsync(12000);
	expect(wrapper.get('[role="alert"]').text()).toContain('编辑器加载失败');
	expect(wrapper.emitted('error')).toHaveLength(1);
	wrapper.unmount();
	wrapper = undefined;
	expect(jest.getTimerCount()).toBe(0);
});

test('article and template drafts keep independent content within the session', () => {
	setActivePinia(createPinia());
	const drafts = useEditorDraftStore();
	drafts.update('article', '<p>文章内容</p>');
	drafts.update('template', '<p>模板内容</p>');
	drafts.update('article', '<p>文章修改</p>');
	expect(drafts.drafts.template).toBe('<p>模板内容</p>');
	expect(drafts.drafts.article).toBe('<p>文章修改</p>');
});

test('the background paste option changes future paste behavior without remounting the editor', async () => {
	wrapper = mount(RichTextEditor, { props: { modelValue: '<p>当前正文</p>' } });
	const adapter = wrapper.getComponent(TinyEditor);
	const options = adapter.props('init');
	const originalInstance = adapter.vm;
	const filter = () => {
		const event = {
			content: '<p style="background-color:#191919">新内容</p>',
			internal: false,
		};
		options.paste_preprocess({ initialized: false }, event);
		return new DOMParser().parseFromString(event.content, 'text/html').querySelector('p')?.style
			.backgroundColor;
	};
	expect(filter()).toBe('');
	await wrapper.get('input[type="checkbox"]').setValue(true);
	expect(filter()).toBe('rgb(25, 25, 25)');
	expect(wrapper.getComponent(TinyEditor).vm).toBe(originalInstance);
	expect(adapter.props('init')).toBe(options);
	expect(wrapper.emitted('update:modelValue')).toBeUndefined();
	await wrapper.setProps({ readonly: true });
	expect(wrapper.get('input[type="checkbox"]').attributes('disabled')).toBeDefined();
});

test('initial normalized HTML is published to the model before opening preview', async () => {
	const raw = '<p><span style="text-align:center;color:#e47198">引言</span></p>';
	const normalized = '<p style="text-align:center"><span style="color:#e47198">引言</span></p>';
	wrapper = mount(RichTextEditor, { props: { modelValue: raw } });
	wrapper.getComponent(TinyEditor).vm.$emit(
		'init',
		{},
		{
			getContent: () => {
				return normalized;
			},
		},
	);
	await wrapper.vm.$nextTick();
	expect(wrapper.emitted('update:modelValue')).toEqual([[normalized]]);
});

test('compatibility diagnostics capture the browser HTML before editor normalization', async () => {
	wrapper = mount(EditorCompatibilityPage);
	type PasteData = { clipboardData: Pick<DataTransfer, 'types' | 'getData'> | null };
	let receive: ((event: PasteData) => void) | undefined;
	const off = jest.fn();
	const editor = {
		getContent: () => {
			return '<p>编辑器中的正文</p>';
		},
		on: (_name: string, handler: (event: PasteData) => void) => {
			receive = handler;
		},
		off,
	};
	wrapper.getComponent(TinyEditor).vm.$emit('init', {}, editor);
	const raw = '<meta charset="utf-8"><span style="font-size:24px">浏览器复制内容</span>';
	receive?.({
		clipboardData: {
			types: ['text/html', 'text/plain'],
			getData: () => {
				return raw;
			},
		},
	});
	await wrapper.vm.$nextTick();
	expect(wrapper.get<HTMLTextAreaElement>('[aria-label="原始剪贴板 HTML"]').element.value).toBe(
		raw,
	);
	expect(wrapper.text()).toContain('text/html、text/plain');
	wrapper.unmount();
	wrapper = undefined;
	expect(off).toHaveBeenCalledWith('paste', expect.any(Function));
});

test('the heading recognition switch changes the paste hook without recreating the editor', async () => {
	wrapper = mount(RichTextEditor, { props: { modelValue: '<p>保留正文</p>' } });
	const adapter = wrapper.getComponent(TinyEditor);
	const instance = adapter.vm;
	const options = adapter.props('init');
	const raw =
		'<meta charset="utf-8"><span style="font-size:24px;text-align:center;letter-spacing:2px;font-weight:400">公众号引言</span>';
	const pasteTag = () => {
		const event = { content: raw, internal: false };
		options.paste_preprocess({ initialized: false }, event);
		return new DOMParser().parseFromString(event.content, 'text/html').body.firstElementChild
			?.localName;
	};
	expect(pasteTag()).toBe('h1');
	await wrapper.get('[aria-label="识别公众号一级标题"]').setValue(false);
	expect(pasteTag()).toBe('p');
	expect(adapter.vm).toBe(instance);
	expect(adapter.props('init')).toBe(options);
	expect(wrapper.emitted('update:modelValue')).toBeUndefined();
	await wrapper.setProps({ readonly: true });
	expect(wrapper.get('[aria-label="识别公众号一级标题"]').attributes('disabled')).toBeDefined();
});

test('paste degradation is explained without recreating the editor or reporting a save', async () => {
	wrapper = mount(RichTextEditor);
	const adapter = wrapper.getComponent(TinyEditor);
	const instance = adapter.vm;
	const event = {
		content:
			'<div style="display:flex"><p>左栏</p><p>右栏</p></div><img src="file:///image.png" alt="图示">',
		internal: false,
	};
	adapter.props('init').paste_preprocess({ initialized: false }, event);
	await wrapper.vm.$nextTick();
	expect(wrapper.text()).toContain('复杂布局已改为普通顺序阅读');
	expect(wrapper.text()).toContain('不可用的图片地址已移除');
	expect(event.content).toContain('图片未保留：图示');
	expect(adapter.vm).toBe(instance);
	expect(wrapper.emitted('error')).toBeUndefined();
});
