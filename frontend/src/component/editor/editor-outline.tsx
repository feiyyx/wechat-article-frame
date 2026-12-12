import { defineComponent, ref, type PropType } from 'vue';
import type { Editor } from 'tinymce';
import { useEditorOutline } from './editor-outline.store';
import { planSectionMove } from './section-move';
import { focusBlock } from './editor-outline.store';
import { useImageStore } from '../../store/image.store';
import { hasImageImports } from './image-imports';
import './editor-outline.scss';
export default defineComponent({
	name: 'EditorOutline',
	props: { editor: { type: Object as PropType<Editor> } },
	setup(props) {
		const outline = useEditorOutline(() => {
			return props.editor;
		});
		const note = ref('');
		const images = useImageStore();
		function move(index: number, direction: 1 | -1) {
			const editor = props.editor;
			const row = outline.entries.value[index];
			if (!editor || !row || editor.removed || editor.mode.isReadOnly()) {
				note.value = '编辑器暂时不可用，请稍后重试。';
				return;
			}
			const body = editor.getBody();
			if (
				hasImageImports(images.article) ||
				images.article.tasks.some((task) => {
					return ['queued', 'compressing', 'uploading'].includes(task.status);
				}) ||
				body.querySelector(
					'img[src^="blob:"],img[src^="data:"],img[src*="wf-image-import="]',
				)
			) {
				note.value = '还有图片未处理完成，请先完成上传或移除失败的图片。';
				return;
			}
			note.value = '';
			try {
				const plan = planSectionMove(body, row.node, direction);
				const before = editor.getContent();
				if (!window.confirm(plan.summary)) {
					return;
				}
				if (editor.removed || editor.getContent() !== before || !body.contains(row.node)) {
					note.value = '正文已变化，请重新确认移动范围。';
					return;
				}
				editor.undoManager.add();
				editor.undoManager.transact(() => {
					plan.apply();
					focusBlock(editor, row.node);
				});
				editor.dispatch('change');
				note.value = '已移动整节，可撤销。';
			} catch (error) {
				note.value = error instanceof Error ? error.message : '无法确认章节边界。';
			}
		}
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
							{note.value && <p role="status">{note.value}</p>}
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
										<button
											type="button"
											aria-label={`上移整节 ${title}`}
											title="上移整节"
											onClick={() => {
												return move(index, -1);
											}}
										>
											↑
										</button>
										<button
											type="button"
											aria-label={`下移整节 ${title}`}
											title="下移整节"
											onClick={() => {
												return move(index, 1);
											}}
										>
											↓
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
