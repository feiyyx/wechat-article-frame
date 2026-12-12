import EditorSnippets from './editor-snippets';
import DeliveryProof from '../../component/editor/delivery-proof';
import {
	defineComponent,
	nextTick,
	ref,
	shallowRef,
	watch,
} from 'vue';
import { RouterLink } from 'vue-router';
import { useCopySession } from '../../component/editor/article-copy.store';
import EditorOutline from '../../component/editor/editor-outline';
import RichTextEditor from '../../component/editor/rich-text-editor';
import UiButton from '../../component/ui/button';
import UiNotice from '../../component/ui/notice';
import SaveLocation from './save-location';
import EditorSaveStatus from './editor-save-status';
import EditorSaveFeedback from './editor-save-feedback';
import UiDialog from '../../component/ui/dialog';
import DocumentNameDialog from '../../component/ui/document-name-dialog';
import EditorRecovery from './editor-recovery';
import EditorActionBar from './editor-action-bar';
import EditorApplyTemplate from './editor-apply-template';
import PhonePreview from '../../component/preview/phone-preview';
import { useEditorPage } from './editor.store';
import './editor.scss';

export default defineComponent({
	name: 'EditorPage',
	setup() {
		const page = useEditorPage();
		const copySession = useCopySession(
			() => {
				return page.html.value;
			},
			() => {
				return `${page.kind.value}:${page.draft[page.kind.value].generation}:${page.draft[page.kind.value].document?.id ?? ''}:${page.kind.value === 'article' ? (page.draft.workingDraft.document?.id ?? '') : ''}`;
			},
		);
		const editorContainer = shallowRef<HTMLElement>();
		const loadCancel = ref<HTMLButtonElement>();
		const nameInput = ref<HTMLInputElement>();

		// Keep the resolution close to the visible save controls: jump to the field or
		// task that blocks the save instead of leaving the author to find it.
		function resolveSaveFailure(failure: string) {
			if (failure === 'name') {
				// The name field lives in the collapsed settings panel; reveal it first.
				const settings = document.querySelector<HTMLDetailsElement>('.editor-settings');
				if (settings) {
					settings.open = true;
				}
				nameInput.value?.scrollIntoView?.({ block: 'center' });
				nameInput.value?.focus();
				nameInput.value?.select();
				return;
			}
			if (failure === 'image') {
				const status = document.getElementById('editor-image-status');
				status?.scrollIntoView?.({ block: 'center' });
				status?.querySelector<HTMLElement>('button')?.focus();
				return;
			}
			if (failure === 'conflict') {
				void page.confirmLoad();
			}
		}
		watch(page.pendingLoad, async (pending) => {
			if (pending) {
				await nextTick();
				loadCancel.value?.focus();
			}
		});
		return () => {
			return (
				<div class={['editor-page', { 'editor-page--split': page.previewOpen.value }]}>
					{page.application.open.value && (
						<EditorApplyTemplate state={page.application} />
					)}
					{page.saveAsTemplate.open.value && (
						<DocumentNameDialog
							title="另存为模板"
							label="模板名称"
							confirmText="创建模板"
							modelValue={page.saveAsTemplate.name.value}
							onUpdate:modelValue={(value: string) => {
								page.saveAsTemplate.name.value = value;
							}}
							busy={page.saveAsTemplate.busy.value}
							error={page.saveAsTemplate.error.value}
							onClose={page.saveAsTemplate.close}
							onConfirm={page.saveAsTemplate.confirm}
						>
							<p>
								将确认时的当前文章内容另存为独立模板，包含尚未保存的排版和图片。原文章、服务器草稿和当前模板编辑保持。
							</p>
						</DocumentNameDialog>
					)}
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
						</div>
					</div>
					{page.archive.message.value && (
						<UiNotice tone="success" message={page.archive.message.value} />
					)}
					{page.saveAsTemplate.created.value && (
						<div class="editor-reuse-result">
							<UiNotice
								tone="success"
								message={`已将确认时的内容另存为模板“${page.saveAsTemplate.created.value.name}”，当前文章及后续输入仍保留。`}
							/>
							<RouterLink
								class="preview-edit-link"
								to={{
									path: '/editor',
									query: {
										kind: 'template',
										id: page.saveAsTemplate.created.value.id,
									},
								}}
							>
								打开已创建模板 →
							</RouterLink>
						</div>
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
					{page.kind.value === 'article' &&
						!page.loading.value &&
						!page.loadError.value &&
						!page.pendingLoad.value && (
						<DeliveryProof
							editing
							article={page.draft.article.document ?? undefined}
							canMark={
								!page.dirty.value &&
								!page.draft.writing() &&
								!page.draft.article.conflicted &&
								!page.draft.article.deleted &&
								!page.draft.workingDraft.active
							}
							key={`${page.kind.value}:${page.draft.article.generation}`}
							source="当前编辑稿（含未保存修改）"
							input={{ content: page.html.value, ...page.metadata.value }}
						/>
					)}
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
										<EditorSaveStatus status={page.saveStatus.value} />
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
													{page.draft.workingDraft
														.pausedForTemplate &&
														!page.draft.workingDraft.conflicted &&
														!page.draft.workingDraft.deleted
														? '应用模板后自动保存已暂停，请核对或撤销；手动保存草稿后恢复。'
														: '自动保存已暂停，请重新打开核对修订，或另存为副本。'}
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
									{page.draftStateNote.value && (
										<UiNotice
											data-testid="draft-state-unavailable"
											message={page.draftStateNote.value}
										/>
									)}
								</>
							) : (
								<>
									<EditorSaveStatus status={page.saveStatus.value} template />
									<UiNotice message="模板正文可包含固定页头、示例内容、图片和页尾。保存模板不会更新已有文章。" />
									{page.draft.template.message && (
										<UiNotice
											tone={page.draft.template.failed ? 'error' : 'success'}
											message={page.draft.template.message}
										/>
									)}
									{(page.draft.template.failed ||
										page.draft.template.conflicted) && (
										<div class="editor-page-actions">
											<UiButton
												data-action="download-backup"
												onClick={page.archive.download}
											>
												下载完整文档备份
											</UiButton>
											{page.draft.template.conflicted && (
												<UiButton
													data-action="reload-template"
													disabled={page.draft.writing()}
													onClick={page.reloadTemplate}
												>
													重新读取模板
												</UiButton>
											)}
										</div>
									)}
								</>
							)}
							{page.loadError.value && (
								<UiNotice tone="error" message={page.loadError.value} />
							)}
							{page.kind.value === 'article' &&
								!page.loadError.value &&
								!page.loading.value && (
								<EditorOutline editor={page.application.editor.value} />
							)}
							{page.kind.value === 'article' && page.application.editor.value && (
								<EditorSnippets
									key={page.draft.article.generation}
									editor={page.application.editor.value}
									disabled={
										page.loading.value ||
										page.pendingLoad.value ||
										!!page.loadError.value ||
										page.draft.writing()
									}
								/>
							)}
							<RichTextEditor
								copySession={copySession}
								onReady={(editor) => {
									editorContainer.value = editor.getContainer();
									page.application.editor.value = editor;
								}}
								imageKind={page.kind.value}
								readonly={
									page.loading.value ||
									!!page.loadError.value ||
									page.pendingLoad.value
								}
								modelValue={page.html.value}
								settingsTitle={`${
									page.kind.value === 'template' ? '模板设置' : '文章设置'
								}${
									page.documentTitle.value ? ` · ${page.documentTitle.value}` : ''
								}`}
								onUpdate:modelValue={(html: string) => {
									page.html.value = html;
								}}
								settings={() => {
									return (
										<>
											<label class="document-title-field">
												<span>
													{page.kind.value === 'template'
														? '模板名称'
														: '文章名称'}
												</span>
												<input
													ref={nameInput}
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
													名称用于识别文档，也作为默认预览标题；可在“预览信息”中单独设置标题。正文标题通过下方编辑器设置。
												</small>
											</label>
											{
												<details class="article-metadata">
													<summary>
														{page.kind.value === 'template'
															? '预览信息（随模板保存）'
															: '预览信息（随文章保存）'}
													</summary>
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
																value={page.metadata.value.title}
																placeholder="留空时使用文档名称"
																onInput={(event) => {
																	page.updateMetadata(
																		'title',
																		event,
																	);
																}}
															/>
														</label>
														<label>
															作者
															<input
																name="preview-author"
																maxlength="100"
																value={page.metadata.value.author}
																placeholder="留空时使用预览示意作者"
																onInput={(event) => {
																	page.updateMetadata(
																		'author',
																		event,
																	);
																}}
															/>
														</label>
														<label>
															预览日期
															<input
																name="preview-date"
																type="date"
																value={
																	page.metadata.value
																		.previewDate ?? ''
																}
																onInput={(event) => {
																	page.updateMetadata(
																		'previewDate',
																		event,
																	);
																}}
															/>
														</label>
														<label>
															摘要
															<textarea
																name="article-summary"
																maxlength="2000"
																value={page.metadata.value.summary}
																onInput={(event) => {
																	if (
																		event.target instanceof
																		HTMLTextAreaElement
																	) {
																		page.metadata.value.summary =
																			event.target.value;
																	}
																}}
															/>
														</label>
													</fieldset>
												</details>
											}
											{page.kind.value === 'article' && (
												<div class="editor-template-entry">
													<UiButton
														data-action="apply-template"
														disabled={
															!page.application.ready.value ||
															page.application.blocked.value ||
															page.loading.value ||
															page.pendingLoad.value ||
															!!page.loadError.value
														}
														onClick={page.application.begin}
													>
														应用模板
													</UiButton>
													<span>选择已保存模板替换正文，支持撤销。</span>
												</div>
											)}
											{page.application.message.value && (
												<UiNotice
													message={page.application.message.value}
												/>
											)}
										</>
									);
								}}
							/>
							{page.kind.value === 'article' && (
								<EditorActionBar editor={editorContainer.value}>
									<SaveLocation page={page} />
									<EditorSaveFeedback
										feedback={page.saveFeedback.value}
										onResolve={resolveSaveFailure}
									/>
									<UiButton
										data-action="save-as-template"
										disabled={
											page.draft.writing() ||
											page.saveAsTemplate.busy.value ||
											page.loading.value ||
											page.pendingLoad.value ||
											!!page.loadError.value
										}
										onClick={page.saveAsTemplate.begin}
									>
										另存为模板
									</UiButton>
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
							{page.kind.value === 'template' && (
								<EditorActionBar editor={editorContainer.value}>
									<SaveLocation page={page} />
									<EditorSaveFeedback
										feedback={page.saveFeedback.value}
										onResolve={resolveSaveFailure}
									/>
									<UiButton
										data-action="save"
										variant="primary"
										loading={page.draft.template.saving}
										disabled={
											page.draft.writing() ||
											page.loading.value ||
											page.pendingLoad.value ||
											!!page.loadError.value ||
											page.draft.template.conflicted ||
											page.draft.template.deleted
										}
										onClick={page.save}
									>
										保存模板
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
									editor={
										!page.loading.value &&
										!page.pendingLoad.value &&
										!page.loadError.value &&
										page.kind.value === 'article'
											? page.application.editor.value
											: undefined
									}
									copySession={copySession}
									html={page.html.value}
									title={page.previewTitle.value}
									author={page.metadata.value.author || undefined}
									date={page.metadata.value.previewDate || undefined}
								/>
							</aside>
						)}
					</div>
				</div>
			);
		};
	},
});
