import {
	defineComponent,
	nextTick,
	type PropType,
	type VNodeChild,
} from 'vue';
import TinyEditor from '@tinymce/tinymce-vue';
import type { Editor } from 'tinymce';
import UiNotice from '../ui/notice';
import { editorAssetRoot } from './editor-options';
import { useRichTextEditor } from './rich-text-editor.store';
import type { CopySession } from './article-copy.store';
import ArticleCopy from './article-copy';
import { useEditorImages } from './editor-images.store';
import type { ImageKind } from '../../store/image.store';
import UiButton from '../ui/button';

export default defineComponent({
	name: 'RichTextEditor',
	props: {
		copySession: { type: Object as PropType<CopySession> },
		modelValue: { type: String, default: '' },
		readonly: Boolean,
		imageKind: String as PropType<ImageKind>,
		settingsTitle: { type: String, default: '' },
		settings: {
			type: Function as PropType<() => VNodeChild>,
			default: undefined,
		},
	},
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
		const images = props.imageKind
			? useEditorImages(
					() => {
						return props.imageKind ?? 'article';
					},
					() => {
						return props.modelValue;
					},
					(html) => {
						return emit('update:modelValue', html);
					},
					() => {
						return props.readonly;
					},
				)
			: undefined;
		const state = useRichTextEditor(
			() => {
				return props.modelValue;
			},
			(html) => {
				return emit('update:modelValue', html);
			},
			(editor) => {
				images?.bind(editor);
				return emit('ready', editor);
			},
			(message) => {
				return emit('error', message);
			},
			images?.hooks,
			props.copySession,
		);
		// The paste switches and the copy panel belong to the document settings, not
		// to the editing surface: the page passes the metadata fields into the same slot.
		const renderSettings = () => {
			return (
				<>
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

					<ArticleCopy state={state.copy} />
				</>
			);
		};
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
					{props.settings ? (
						<details class="editor-settings">
							<summary>
								<span class="editor-settings-title">
									{props.settingsTitle || '文档设置'}
								</span>
								<span class="editor-settings-hint">名称、预览、模板与复制</span>
								<span class="editor-settings-chevron" aria-hidden="true" />
							</summary>
							<div class="editor-settings-body">
								{props.settings()}
								{renderSettings()}
							</div>
						</details>
					) : (
						renderSettings()
					)}
					{images && (
						<input
							ref={images.input}
							type="file"
							accept="image/jpeg,image/png,image/webp,image/gif"
							hidden
							aria-label="替换图片文件"
							onChange={images.selected}
						/>
					)}
					<div class="paste-feedback">
						{state.pasteMessage.value && (
							<UiNotice message={state.pasteMessage.value} />
						)}
						{state.cleanup.available.value && !props.readonly && (
							<UiButton data-action="clean-paste" onClick={state.cleanup.clear}>
								仅清除本次粘贴的文字样式
							</UiButton>
						)}
					</div>
					{images?.hasStatus.value && (
						<section
							id="editor-image-status"
							class="editor-images"
							aria-label="图片处理状态"
						>
							{(images.error.value || images.takeover.error.value) && (
								<UiNotice
									tone="error"
									message={images.error.value || images.takeover.error.value}
								/>
							)}
							{images.takeover.imports.value
								.filter((job) => {
									return (
										job.status !== 'complete' &&
										images.takeover.present(job).length > 0
									);
								})
								.map((job) => {
									return (
										<div class="editor-image-source" key={job.id} role="status">
											<span>
												{job.status === 'queued'
													? '等待读取图片…'
													: job.status === 'reading'
														? '正在读取图片…'
														: job.status === 'external'
															? '已保留外链图片，依赖原站访问。'
															: '图片尚未接管。'}{' '}
												{job.note}
											</span>
											{['external', 'failed'].includes(job.status) && (
												<>
													<UiButton
														disabled={props.readonly}
														onClick={() => {
															return images.takeover.retry(job);
														}}
													>
														重试读取
													</UiButton>
													<UiButton
														disabled={props.readonly}
														onClick={() => {
															return images.replaceSource(job);
														}}
													>
														选择本地文件替换
													</UiButton>
												</>
											)}
										</div>
									);
								})}
							{images.visible.value.length > 0 && (
								<ul class="editor-images__tasks" aria-live="polite">
									{images.visible.value.map((task) => {
										return (
											<li key={task.id}>
												<span>
													{task.name}：
													{
														{
															queued: '等待处理…',
															compressing: '压缩中…',
															uploading: '上传中…',
															success: '图片已上传。',
															failed: '上传失败。',
														}[task.status]
													}{' '}
													{task.note}
												</span>
												{task.status === 'failed' && (
													<UiButton
														disabled={props.readonly}
														onClick={() => {
															return images.retry(task);
														}}
													>
														重试图片
													</UiButton>
												)}
											</li>
										);
									})}
								</ul>
							)}
						</section>
					)}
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
