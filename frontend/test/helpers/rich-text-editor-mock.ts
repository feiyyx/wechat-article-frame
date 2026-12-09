import { defineComponent, type PropType, type VNode } from 'vue';

// Page tests replace TinyMCE with a stub. The document name, preview metadata and
// template entry now live in the editor's settings slot, so the stub must render
// whatever the page passes there; otherwise those fields disappear from the tree.
export const richTextEditorMock = defineComponent({
	name: 'RichTextEditor',
	props: {
		modelValue: { type: String, default: '' },
		readonly: Boolean,
		settingsTitle: { type: String, default: '' },
		settings: {
			type: Function as PropType<() => VNode | null>,
			default: undefined,
		},
	},
	setup(props) {
		return () => {
			return props.settings ? props.settings() : null;
		};
	},
});
