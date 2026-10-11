import { defineComponent, nextTick } from 'vue';
import TinyEditor from '@tinymce/tinymce-vue';
import type { Editor } from 'tinymce';
import UiNotice from '../ui/notice';
import { editorAssetRoot } from './editor-options';
import { useRichTextEditor } from './rich-text-editor.store';
import ArticleCopy from './article-copy';

export default defineComponent({
	name: 'RichTextEditor',
	props: { modelValue: { type: String, default: '' }, readonly: Boolean },
	emits: {
		'update:modelValue': (_html: string) => {
			return true;
		},
		ready: (_editor: Editor) => {
			return true;
		},
		error: (_message: string) => {
			return true;
		},
	},
	setup(props, { emit }) {
		const state = useRichTextEditor(
			() => {
				return props.modelValue;
			},
			(html) => {
				return emit('update:modelValue', html);
			},
			(editor) => {
				return emit('ready', editor);
			},
			(message) => {
				return emit('error', message);
			},
		);
		return () => {
			return (
				<section
					class="rich-editor-shell"
					aria-label="正文编辑区"
					aria-busy={state.loading.value}
				>
					{state.loading.value && (
						<p class="editor-loading" role="status">
							正在准备编辑器…
						</p>
					)}
					{state.error.value && <UiNotice tone="error" message={state.error.value} />}
					<div class="editor-paste-controls">
						<label class="editor-paste-options">
							<input
								type="checkbox"
								checked={state.preservePasteBackground.value}
								disabled={props.readonly}
								onChange={state.updateBackground}
							/>
							粘贴时保留背景色
						</label>
						<label
							class="editor-paste-options"
							title="缺少原标题标签时，将 24px、居中、2px 字间距和正常字重的文字片段识别为一级标题。"
						>
							<input
								type="checkbox"
								aria-label="识别公众号一级标题"
								checked={state.recognizeWechatTitle.value}
								disabled={props.readonly}
								onChange={state.updateHeadingRecognition}
							/>
							识别公众号一级标题
						</label>
					</div>
					<p class="editor-footnote">
						普通粘贴保留支持的格式；工具栏“粘贴为文本”可切换纯文本模式。以文字复制的
						HTML 源码会直接显示为文字。
					</p>
					{state.pasteMessage.value && <UiNotice message={state.pasteMessage.value} />}
					<ArticleCopy state={state.copy} />
					<TinyEditor
						init={state.init}
						licenseKey="gpl"
						tinymceScriptSrc={`${editorAssetRoot}/tinymce.min.js`}
						modelValue={props.modelValue}
						readonly={props.readonly}
						modelEvents="input change undo redo compositionend setcontent"
						{...{
							onInit: (event: unknown, editor: Editor) => {
								state.ready(event, editor);
								// TinyMCE applies initial readonly in a later handler of the same init event.
								void nextTick(() => {
									if (!editor.removed) {
										editor.mode?.set(props.readonly ? 'readonly' : 'design');
									}
								});
							},
							'onUpdate:modelValue': (html: string) => {
								return emit('update:modelValue', html);
							},
						}}
					/>
				</section>
			);
		};
	},
});
