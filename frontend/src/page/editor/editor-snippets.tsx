import {
	defineComponent,
	ref,
	shallowRef,
	onBeforeUnmount,
	type PropType,
} from 'vue';
import type { Editor } from 'tinymce';
import type { TemplateMetadata } from '../../../../backend/app/lib/template-document';
import { imageReferenceError } from '../../../../backend/app/lib/image-policy';
import { articleStyleVersion } from '../../../../backend/app/lib/article-style';
import { useImageStore, referencedImages } from '../../store/image.store';
import { cleanArticleHtml } from '../../component/editor/sanitize-html';
import { saveTemplate, listTemplates, prepareTemplateApplication } from '../../request/template';
import { prepareTemplateBody } from './editor-apply-template.store';
import UiButton from '../../component/ui/button';
import DocumentNameDialog from '../../component/ui/document-name-dialog';

const prefix = '片段 · ';
export default defineComponent({
	name: 'EditorSnippets',
	props: { editor: { type: Object as PropType<Editor>, required: true }, disabled: Boolean },
	setup(props) {
		const images = useImageStore();
		const note = ref('');
		const busy = ref(false);
		const name = ref('');
		const error = ref('');
		const selection = shallowRef<{
			content: string;
			resources: typeof images.article.resources;
		}>();
		const items = shallowRef<TemplateMetadata[]>([]);
		const controller = new AbortController();
		onBeforeUnmount(() => {
			return controller.abort();
		});
		function begin() {
			const editor = props.editor;
			note.value = '';
			error.value = '';
			name.value = '';
			if (editor.selection.isCollapsed()) {
				note.value = '请先在编辑器内选中要保存的文字或图片。';
				return;
			}
			const content = cleanArticleHtml(
				images.normalize('article', editor.selection.getContent({ format: 'html' })),
			).html;
			const root = document.createElement('template');
			root.innerHTML = content;
			if (!root.content.textContent?.trim() && !root.content.querySelector('img,hr')) {
				note.value = '所选内容为空，请重新选择。';
				return;
			}
			const resources = referencedImages(content, images.article.resources);
			const failure = imageReferenceError(
				Array.from(root.content.querySelectorAll('img'), (node) => {
					return node.getAttribute('src') ?? '';
				}),
				resources,
			);
			if (failure) {
				note.value = failure;
				return;
			}
			selection.value = { content, resources };
		}
		async function save() {
			if (!selection.value || busy.value) {
				return;
			}
			if (!name.value.trim() || name.value.trim().length > 120 - prefix.length) {
				error.value = '请填写 1 到 115 个字符的片段名称。';
				return;
			}
			busy.value = true;
			try {
				const created = await saveTemplate(
					{
						formatVersion: 1,
						type: 'template',
						name: prefix + name.value.trim(),
						title: '',
						summary: '',
						author: '',
						previewDate: null,
						styleVersion: articleStyleVersion,
						status: 'draft',
						...selection.value,
					},
					null,
				);
				if (!controller.signal.aborted) {
					items.value = [created, ...items.value];
					selection.value = undefined;
					note.value = '已独立保存。可以在模板列表中编辑或删除片段。';
				}
			} catch (reason) {
				error.value = reason instanceof Error ? reason.message : '片段未能保存，请重试。';
			} finally {
				busy.value = false;
			}
		}
		async function refresh() {
			if (busy.value) {
				return;
			}
			busy.value = true;
			note.value = '';
			try {
				const list = await listTemplates(controller.signal);
				items.value = list.templates.filter((item) => {
					return item.name.startsWith(prefix);
				});
				if (list.issues.length) {
					note.value = '部分模板不可读取，请前往模板列表核对。';
				} else if (!items.value.length) {
					note.value = '暂无片段，选中正文后即可保存。';
				}
			} catch {
				note.value = '暂时无法读取片段，请重试。';
			} finally {
				busy.value = false;
			}
		}
		async function insert(item: TemplateMetadata) {
			const editor = props.editor;
			if (busy.value || editor.removed || props.disabled || editor.mode.isReadOnly()) {
				return;
			}
			if (!editor.selection.isCollapsed()) {
				note.value = '请先在正文中单击要插入的位置，原选区已保留。';
				return;
			}
			const range = editor.selection.getRng().cloneRange();
			const before = editor.getContent();
			const context = images.article;
			busy.value = true;
			note.value = '';
			try {
				const source = await prepareTemplateApplication(item, controller.signal);
				if (
					controller.signal.aborted ||
					editor.removed ||
					editor !== props.editor ||
					props.disabled ||
					context !== images.article
				) {
					return;
				}
				const now = editor.selection.getRng();
				if (
					editor.getContent() !== before ||
					!editor.getBody().contains(range.startContainer) ||
					now.startContainer !== range.startContainer ||
					now.startOffset !== range.startOffset ||
					!now.collapsed
				) {
					note.value = '正文或光标位置已变化，请重新选择插入位置。';
					return;
				}
				const prepared = prepareTemplateBody(source, context.resources);
				const original = context.resources;
				editor.focus();
				editor.selection.setRng(range);
				editor.undoManager.add();
				try {
					context.resources = prepared.resources;
					editor.undoManager.transact(() => {
						return editor.insertContent(prepared.content);
					});
					editor.dispatch('change');
				} catch (cause) {
					context.resources = original;
					editor.undoManager.ignore(() => {
						editor.setContent(before);
					});
					throw cause;
				}
				note.value = '已插入独立副本，可一次撤销。';
			} catch (reason) {
				note.value =
					reason instanceof Error ? reason.message : '插入失败，请检查片段和图片。';
			} finally {
				busy.value = false;
			}
		}
		return () => {
			return (
				<details
					class="editor-outline editor-snippets"
					onToggle={(event) => {
						if ((event.currentTarget as HTMLDetailsElement).open) {
							void refresh();
						}
					}}
				>
					<summary>常用图文片段</summary>
					<div class="snippet-panel">
						<div class="editor-page-actions">
							<UiButton
								data-action="save-snippet"
								disabled={busy.value || props.disabled}
								onClick={begin}
							>
								保存选区为片段
							</UiButton>
							<UiButton disabled={busy.value} onClick={refresh}>
								刷新片段
							</UiButton>
						</div>
						<p>单击正文确定插入位置，再选择片段。片段在模板列表中以“片段 · ”开头。</p>
						{note.value && <p role="status">{note.value}</p>}
						{items.value.map((item) => {
							return (
								<UiButton
									key={item.id}
									data-action="insert-snippet"
									disabled={busy.value || props.disabled}
									onClick={() => {
										return void insert(item);
									}}
								>
									插入 · {item.name.slice(prefix.length)}
								</UiButton>
							);
						})}
						{selection.value && (
							<DocumentNameDialog
								title="保存图文片段"
								confirmText="保存片段"
								label="片段名称"
								modelValue={name.value}
								onUpdate:modelValue={(value) => {
									name.value = value;
								}}
								busy={busy.value}
								error={error.value}
								onClose={() => {
									selection.value = undefined;
								}}
								onConfirm={save}
							>
								<p>将当前选区保存为独立片段，其他文章不会随片段变化。</p>
							</DocumentNameDialog>
						)}
					</div>
				</details>
			);
		};
	},
});
