import { defineComponent, type PropType } from 'vue';
import type { Editor } from 'tinymce';
import { useEditorOutline } from './editor-outline.store';
import './editor-outline.scss';
export default defineComponent({
	name: 'EditorOutline',
	props: { editor: { type: Object as PropType<Editor> } },
	setup(props) {
		const outline = useEditorOutline(() => {
			return props.editor;
		});
		return () => {
			return (
				<details
					class="editor-outline"
					onToggle={(event) => {
						outline.open.value = (event.currentTarget as HTMLDetailsElement).open;
					}}
				>
					<summary>
						文章大纲{outline.open.value && ` · ${outline.entries.value.length} 个标题`}
					</summary>
					{outline.open.value && (
						<nav aria-label="按标题定位正文">
							{outline.entries.value.length === 0 && (
								<p>设置一级至六级标题后，可从这里跳到对应章节。</p>
							)}
							{outline.entries.value.map(({ title, level }, index) => {
								return (
									<div
										key={index}
										class="outline-entry"
										style={{ paddingInlineStart: `${(level - 1) * 12}px` }}
									>
										<button
											type="button"
											aria-current={
												outline.selected.value === index
													? 'location'
													: undefined
											}
											onClick={() => {
												return outline.jump(index);
											}}
										>
											<small>H{level}</small>
											{title}
										</button>
									</div>
								);
							})}
						</nav>
					)}
				</details>
			);
		};
	},
});
