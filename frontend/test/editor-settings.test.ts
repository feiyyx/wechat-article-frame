import { expect, jest, test } from '@jest/globals';
import { mount } from '@vue/test-utils';
import { h } from 'vue';
import RichTextEditor from '../src/component/editor/rich-text-editor';

// Loading the real TinyMCE is neither needed nor possible here; the settings
// panel renders before the editor instance and is what this test covers.
jest.mock('@tinymce/tinymce-vue', () => {
	return {
		__esModule: true,
		default: {
			name: 'TinyEditor',
			props: ['modelValue', 'readonly', 'init'],
			render: () => {
				return null;
			},
		},
	};
});

test('document settings collapse into one panel above the editing surface', () => {
	const wrapper = mount(RichTextEditor, {
		props: {
			modelValue: '<p>正文</p>',
			settingsTitle: '文章设置 · test-11',
			settings: () => {
				return h('input', { name: 'document-title' });
			},
		},
	});
	const panel = wrapper.get('details.editor-settings');
	expect(panel.element.hasAttribute('open')).toBe(false);
	expect(panel.get('summary').text()).toContain('文章设置 · test-11');
	expect(panel.find('[name="document-title"]').exists()).toBe(true);
	expect(panel.find('.article-metadata').exists()).toBe(false);
	expect(panel.find('.editor-paste-controls').exists()).toBe(true);
	expect(panel.find('.article-copy').exists()).toBe(true);
	// Nothing from the settings stays outside the panel above the toolbar.
	expect(wrapper.find('.rich-editor-shell > .editor-paste-controls').exists()).toBe(false);
	wrapper.unmount();
});

test('pages without a settings slot keep the paste switches inline', () => {
	const wrapper = mount(RichTextEditor, { props: { modelValue: '' } });
	expect(wrapper.find('details.editor-settings').exists()).toBe(false);
	expect(wrapper.find('.editor-paste-controls').exists()).toBe(true);
	wrapper.unmount();
});
