import { defineComponent, nextTick, type PropType } from 'vue';
import TinyEditor from '@tinymce/tinymce-vue';
import type { Editor } from 'tinymce';
import UiNotice from '../ui/notice';
import { editorAssetRoot } from './editor-options';
import { useRichTextEditor } from './rich-text-editor.store';
import ArticleCopy from './article-copy';
import { useEditorImages } from './editor-images.store';
import type { ImageKind } from '../../store/image.store';
import UiButton from '../ui/button';

export default defineComponent({
	name: 'RichTextEditor',
	props: {
		modelValue: { type: String, default: '' },
		readonly: Boolean,
		imageKind: String as PropType<ImageKind>,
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
					{images && (
						<section class="editor-images" aria-label="本地图片">
							<div class="editor-images__controls">
								<UiButton
									disabled={props.readonly || state.loading.value}
									onClick={() => {
										return images.choose();
									}}
								>
									选择本地图片
								</UiButton>
								<input
									ref={images.input}
									type="file"
									accept="image/jpeg,image/png,image/webp,image/gif"
									hidden
									aria-label="选择图片文件"
									onChange={images.selected}
								/>
								<label>
									<input
										type="checkbox"
										checked={images.lossless.value}
										disabled={props.readonly}
										onChange={(event) => {
											images.lossless.value = (
												event.target as HTMLInputElement
											).checked;
										}}
									/>{' '}
									保真模式（截图 / 文字）
								</label>
							</div>
							<p class="editor-footnote">
								支持 JPEG、PNG、WebP、GIF，选择上限 20
								MiB。粘贴中可读取的图片自动上传；手动输入的外链依赖原站。选中图片可调整宽度、对齐或删除。
							</p>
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
