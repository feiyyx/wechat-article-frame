import {
	defineComponent,
	nextTick,
	ref,
	shallowRef,
	watch,
} from 'vue';
import { RouterLink } from 'vue-router';
import RichTextEditor from '../../component/editor/rich-text-editor';
import UiButton from '../../component/ui/button';
import UiNotice from '../../component/ui/notice';
import UiTooltip from '../../component/ui/tooltip';
import UiDialog from '../../component/ui/dialog';
import EditorRecovery from './editor-recovery';
import EditorActionBar from './editor-action-bar';
import PhonePreview from '../../component/preview/phone-preview';
import { useEditorPage } from './editor.store';
import './editor.scss';

export default defineComponent({
	name: 'EditorPage',
	setup() {
		const page = useEditorPage();
		const editorContainer = shallowRef<HTMLElement>();
		const loadCancel = ref<HTMLButtonElement>();
		watch(page.pendingLoad, async (pending) => {
			if (pending) {
				await nextTick();
				loadCancel.value?.focus();
			}
		});
		return () => {
			const saved = page.saveStatus.value === '已保存';
			const unsaved = page.saveStatus.value === '未保存';
			return (
				<div class={['editor-page', { 'editor-page--split': page.previewOpen.value }]}>
					<EditorRecovery
						recovery={page.recovery}
						archive={page.archive}
						writing={page.draft.writing()}
					/>
					{page.pendingDraft.value && (
						<UiDialog title="覆盖已有草稿？" onClose={page.cancelDraft}>
							{{
								default: () => {
									const pending = page.pendingDraft.value!;
									return (
										<>
											<p>
												已有草稿“{pending.target.name || '未命名草稿'}
												”，是否用当前编辑内容覆盖？
											</p>
											<p class="draft-overwrite-time">
												最近保存于{' '}
												{new Date(pending.target.updatedAt).toLocaleString(
													'zh-CN',
												)}
											</p>
											<p>
												覆盖只更新这份草稿，文章保持原样。取消可继续编辑。
											</p>
											{pending.overwrite &&
												pending.target.sourceArticleRevision !==
												pending.sent.sourceArticleRevision && (
												<p>
													确认后，草稿将以当前文章版本为来源；保留的旧草稿副本不变。
												</p>
											)}
										</>
									);
								},
								actions: () => {
									return (
										<>
											<button
												type="button"
												class="ui-button ui-button--secondary"
												data-dialog-cancel
												onClick={page.cancelDraft}
											>
												取消
											</button>
											<UiButton
												variant="primary"
												data-action="confirm-draft"
												onClick={page.confirmDraft}
											>
												确认覆盖
											</UiButton>
										</>
									);
								},
							}}
						</UiDialog>
					)}
					<div class="editor-page-heading">
						<div>
							<span class="eyebrow">专注内容，慢慢排版</span>
							<h1>{page.title.value}</h1>
						</div>
						<div class="editor-page-actions">
							<UiButton
								data-action="export-package"
								loading={page.archive.busy.value}
								disabled={page.loading.value || page.pendingLoad.value}
								onClick={page.archive.download}
							>
								导出完整文档包
							</UiButton>
							<button
								type="button"
								role="switch"
								class="editor-preview-toggle"
								aria-checked={page.previewOpen.value}
								aria-controls="editor-preview-panel"
								onClick={page.togglePreview}
							>
								<span>即时预览</span>
								<span class="editor-preview-toggle-track" aria-hidden="true">
									<span class="editor-preview-toggle-thumb" />
								</span>
							</button>
							{page.kind.value === 'template' && (
								<UiButton data-action="save" disabled>
									模板保存即将开放
								</UiButton>
							)}
						</div>
					</div>
					{page.archive.message.value && (
						<UiNotice tone="success" message={page.archive.message.value} />
					)}
					{page.archive.error.value && (
						<div class="editor-archive-error">
							<UiNotice tone="error" message={page.archive.error.value} />
							<UiButton
								data-action="export-body-fallback"
								onClick={page.recovery.backup}
							>
								仅下载正文 HTML（不含图片文件）
							</UiButton>
						</div>
					)}
					<nav class="content-kind" aria-label="内容类型">
						{(['article', 'template'] as const).map((value) => {
							return (
								<RouterLink
									key={value}
									to={page.kindLink(value)}
									class={{ 'is-active': page.kind.value === value }}
									aria-current={page.kind.value === value ? 'page' : 'false'}
								>
									{value === 'article' ? '文章' : '模板'}
								</RouterLink>
							);
						})}
					</nav>
					{page.pendingLoad.value && (
						<section
							class="editor-load-confirm"
							role="alertdialog"
							aria-labelledby="editor-load-title"
							aria-describedby="editor-load-description"
						>
							<h2 id="editor-load-title">替换当前编辑内容？</h2>
							<p id="editor-load-description">
								打开另一份文档会替换当前未保存修改。取消可继续保留当前内容。
							</p>
							<div class="editor-page-actions">
								<button
									ref={loadCancel}
									type="button"
									class="ui-button ui-button--secondary"
									onClick={page.cancelLoad}
								>
									取消
								</button>
								<UiButton
									data-action="confirm-load"
									variant="primary"
									onClick={page.confirmLoad}
								>
									读取并替换
								</UiButton>
							</div>
						</section>
					)}
					<div
						class={[
							'editor-workspace',
							{ 'editor-workspace--split': page.previewOpen.value },
						]}
					>
						<div class="editor-column">
							{page.kind.value === 'article' ? (
								<>
									{page.loading.value || page.draft.article.deleted ? (
										<UiNotice
											message={
												page.loading.value
													? '正在读取文章…'
													: '这篇文章已删除。当前内容可另存为副本，也可在文章列表恢复后重新打开。'
											}
										/>
									) : (
										<div
											class={[
												'ui-notice',
												'editor-save-status',
												{
													'editor-save-status--saved': saved,
													'editor-save-status--unsaved': unsaved,
												},
											]}
										>
											{(saved || unsaved) && (
												<svg
													class="editor-save-status-icon"
													viewBox="0 0 24 24"
													fill="currentColor"
													aria-hidden="true"
													focusable="false"
												>
													<circle cx="12" cy="12" r="10" />
													{saved ? (
														<path
															d="m7.5 12 3 3 6-6"
															fill="none"
															stroke="#fff"
															stroke-width="2"
															stroke-linecap="round"
															stroke-linejoin="round"
														/>
													) : (
														<>
															<circle
																cx="12.8"
																cy="7.5"
																r="1.2"
																fill="#fff"
															/>
															<path
																d="M11.2 10.1h2.3l-1.4 6.1h1.1l-.2 1.1H9.9l1.4-6h-1.1z"
																fill="#fff"
															/>
														</>
													)}
												</svg>
											)}
											<span role="status">{page.saveStatus.value}</span>
											<UiTooltip message="文章和服务器草稿分别保存；本机恢复快照不代表服务器保存成功。" />
										</div>
									)}
									{page.draft.article.message && (
										<UiNotice
											tone={page.draft.article.failed ? 'error' : 'success'}
											message={page.draft.article.message}
										/>
									)}
									{(page.draft.article.failed ||
										page.draft.workingDraft.failed ||
										page.draft.article.conflicted) && (
										<UiButton
											data-action="download-backup"
											loading={page.archive.busy.value}
											onClick={page.archive.download}
										>
											下载完整文档备份
										</UiButton>
									)}
									{page.draftSuccess.value && (
										<UiNotice
											data-testid="draft-save-success"
											tone="success"
											message={page.draftSuccess.value}
											closable
											onClose={page.dismissDraftSuccess}
										/>
									)}
									{(page.draft.workingDraft.document ||
										page.draft.workingDraft.saving ||
										page.draft.workingDraft.failed) && (
										<section
											class="server-draft-status"
											aria-label="服务器草稿保存状态"
										>
											<strong role="status" aria-live="off">
												{page.workingStatus.value}
											</strong>
											{page.draft.workingDraft.active &&
												page.workingDirty.value && <p>有未保存修改。</p>}
											{page.draft.workingDraft.active &&
												page.draft.workingDraft.paused && (
												<p>
													自动保存已暂停，请重新打开核对修订，或另存为副本。
												</p>
											)}
											{page.draft.workingDraft.document && (
												<p>
													{(page.draft.workingDraft.saving ||
														page.draft.workingDraft.failed) && (
														<span data-testid="draft-last-save-time">
															上次成功保存距今 {page.elapsed.value}{' '}
															秒；
														</span>
													)}
													最近保存于{' '}
													<time
														datetime={
															page.draft.workingDraft.document
																.updatedAt
														}
													>
														{new Date(
															page.draft.workingDraft.document
																.updatedAt,
														).toLocaleString('zh-CN')}
													</time>
													<RouterLink
														to={{
															path: '/editor',
															query: {
																kind: 'article',
																draftId:
																	page.draft.workingDraft.document
																		.id,
															},
														}}
													>
														{page.draft.workingDraft.active
															? '当前草稿链接'
															: '查看保留的草稿'}
													</RouterLink>
												</p>
											)}
											{(page.draft.workingDraft.failed ||
												page.draft.workingDraft.deleted) &&
												page.draft.workingDraft.message && (
												<UiNotice
													tone={
														page.draft.workingDraft.failed
															? 'error'
															: 'success'
													}
													message={page.draft.workingDraft.message}
												/>
											)}
										</section>
									)}
								</>
							) : (
								<UiNotice message="模板尚未开放服务器保存；编辑内容会持续写入本机恢复快照。" />
							)}
							{page.loadError.value && (
								<UiNotice tone="error" message={page.loadError.value} />
							)}
							<label class="document-title-field">
								<span>
									{page.kind.value === 'template'
										? '模板名称（预览标题）'
										: '文章名称'}
								</span>
								<input
									name="document-title"
									type="text"
									value={page.documentTitle.value}
									maxlength="120"
									disabled={
										page.loading.value ||
										!!page.loadError.value ||
										page.pendingLoad.value
									}
									placeholder={
										page.kind.value === 'template'
											? '请输入模板名称'
											: '请输入文章名称'
									}
									aria-describedby="document-name-help"
									onInput={page.updateTitle}
								/>
								<small id="document-name-help">
									名称用于识别文档，也作为默认预览标题；文章可在“预览信息”中单独设置标题。正文标题通过下方编辑器设置。
								</small>
							</label>
							{page.kind.value === 'article' && (
								<details class="article-metadata">
									<summary>预览信息（随文章保存）</summary>
									<fieldset
										disabled={
											page.loading.value ||
											!!page.loadError.value ||
											page.pendingLoad.value
										}
									>
										<label>
											预览标题
											<input
												name="preview-title"
												maxlength="200"
												value={page.draft.article.metadata.title}
												placeholder="留空时使用文章名称"
												onInput={(event) => {
													page.updateMetadata('title', event);
												}}
											/>
										</label>
										<label>
											作者
											<input
												name="preview-author"
												maxlength="100"
												value={page.draft.article.metadata.author}
												placeholder="留空时使用预览示意作者"
												onInput={(event) => {
													page.updateMetadata('author', event);
												}}
											/>
										</label>
										<label>
											预览日期
											<input
												name="preview-date"
												type="date"
												value={
													page.draft.article.metadata.previewDate ?? ''
												}
												onInput={(event) => {
													page.updateMetadata('previewDate', event);
												}}
											/>
										</label>
									</fieldset>
								</details>
							)}
							<RichTextEditor
								onReady={(editor) => {
									editorContainer.value = editor.getContainer();
								}}
								imageKind={page.kind.value}
								readonly={
									page.loading.value ||
									!!page.loadError.value ||
									page.pendingLoad.value
								}
								modelValue={page.html.value}
								onUpdate:modelValue={(html: string) => {
									page.html.value = html;
								}}
							/>
							{page.kind.value === 'article' && (
								<EditorActionBar editor={editorContainer.value}>
									<UiButton
										data-action="save-copy"
										disabled={
											page.articleSaveBusy.value ||
											page.pendingLoad.value ||
											page.loading.value ||
											(!!page.loadError.value &&
												!page.draft.article.document &&
												!page.draft.hasUnsavedArticle())
										}
										onClick={page.saveCopy}
									>
										另存为副本
									</UiButton>
									<UiButton
										data-action="keep-draft"
										loading={page.draft.workingDraft.saving}
										disabled={
											page.draft.writing() ||
											page.loading.value ||
											!!page.loadError.value ||
											(page.draft.workingDraft.active &&
												page.draft.workingDraft.deleted) ||
												page.pendingLoad.value
										}
										onClick={page.keepDraft}
									>
										保存草稿
									</UiButton>

									<UiButton
										data-action="save"
										variant="primary"
										loading={page.draft.article.saving}
										disabled={
											page.articleSaveBusy.value ||
											page.pendingLoad.value ||
											page.loading.value ||
											!!page.loadError.value ||
											page.draft.article.deleted ||
											page.draft.article.conflicted ||
											(page.draft.workingDraft.active &&
												page.draft.workingDraft.deleted)
										}
										onClick={page.save}
									>
										保存文章
									</UiButton>
								</EditorActionBar>
							)}
							<p class="editor-footnote">
								选中文字可设置格式；行距与段前、段后间距作用于当前或选中的段落。支持
								Ctrl / ⌘ + Z 撤销、Ctrl / ⌘ + Shift + Z 重做。
							</p>
						</div>
						{page.previewOpen.value && (
							<aside
								class="editor-preview-panel"
								id="editor-preview-panel"
								aria-label="即时预览面板"
							>
								<div class="preview-panel-heading">
									<h2>阅读效果</h2>
									<span>实时同步</span>
								</div>
								<PhonePreview
									html={page.html.value}
									title={page.previewTitle.value}
									author={
										page.kind.value === 'article'
											? page.draft.article.metadata.author || undefined
											: undefined
									}
									date={
										page.kind.value === 'article'
											? page.draft.article.metadata.previewDate || undefined
											: undefined
									}
								/>
							</aside>
						)}
					</div>
				</div>
			);
		};
	},
});
