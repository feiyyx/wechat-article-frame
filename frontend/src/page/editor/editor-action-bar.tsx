import { defineComponent, type PropType } from 'vue';
import { useEditorActionBar } from './editor-action-bar.store';

export default defineComponent({
	name: 'EditorActionBar',
	props: { editor: Object as PropType<HTMLElement> },
	setup(props, { slots }) {
		const state = useEditorActionBar(() => {
			return props.editor;
		});
		return () => {
			return (
				<div
					ref={state.anchor}
					class="editor-action-bar-anchor"
					style={{ height: `${state.height.value}px` }}
				>
					<div
						ref={state.bar}
						class={[
							'editor-action-bar',
							{ 'editor-action-bar--visible': state.visible.value },
						]}
						style={state.position.value}
						role="group"
						aria-label="文章保存操作"
						aria-hidden={!state.visible.value}
					>
						{slots.default?.()}
					</div>
				</div>
			);
		};
	},
});
