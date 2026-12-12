import {
	defineComponent,
	ref,
	watch,
	nextTick,
} from 'vue';
import { RouterLink } from 'vue-router';
import UiButton from '../../component/ui/button';
import UiNotice from '../../component/ui/notice';
import UiState from '../../component/ui/state';
import UiDialog from '../../component/ui/dialog';
import DocumentNameDialog from '../../component/ui/document-name-dialog';
import ArchiveImport, { ArchiveImportButton } from '../../component/editor/archive-import';
import PhonePreview from '../../component/preview/phone-preview';
import { useTemplatesPage } from './templates.store';
import '../articles/articles.scss';
import './templates.scss';

function time(value: string) {
	return new Intl.DateTimeFormat('zh-CN', {
		year: 'numeric',
		month: '2-digit',
		day: '2-digit',
		hour: '2-digit',
		minute: '2-digit',
	}).format(new Date(value));
}
export default defineComponent({
	name: 'TemplatesPage',
	setup() {
		const page = useTemplatesPage();
		const library = page.library;
		const root = ref<HTMLElement>();
		const renameInput = ref<HTMLInputElement>();
		const panel = ref<HTMLElement>();
		watch(library.renameTarget, async (target) => {
			if (target) {
				await nextTick();
				renameInput.value?.focus();
				renameInput.value?.select();
			}
		});
		watch(
			() => {
				return library.preview.selected.value?.id;
			},
			async (id, previous) => {
				await nextTick();
				if (id) {
					panel.value?.focus({ preventScroll: window.innerWidth > 1000 });
				} else if (previous) {
					root.value
						?.querySelector<HTMLButtonElement>(
							`[data-template-id="${previous}"] [data-action="select-preview"]`,
						)
						?.focus();
				}
			},
		);
		watch(library.deleteTarget, async (target, previous) => {
			if (!target && previous) {
				await nextTick();
				(
					root.value?.querySelector<HTMLButtonElement>(
						`[data-template-id="${previous.id}"] [data-action="delete"]`,
					) ?? root.value?.querySelector<HTMLButtonElement>('[data-action="view-active"]')
				)?.focus();
			}
		});
		watch(library.deletedMode, async (deleted) => {
			await nextTick();
			root.value
				?.querySelector<HTMLButtonElement>(
					`[data-action="${deleted ? 'view-deleted' : 'view-active'}"]`,
				)
				?.focus();
		});
		return () => {
			return (
				<div
					ref={root}
					class={[
						'articles-page',
						{ 'articles-page--preview': library.preview.selected.value },
					]}
				>
					<header class="articles-heading">
						<div>
							<span class="eyebrow">保存常用结构与排版</span>
							<h1>模板列表</h1>
							<p>找到已保存的模板，继续编辑和整理常用排版。</p>
						</div>
						<div class="articles-actions">
							<ArchiveImportButton
								state={library.importer}
								disabled={library.locked.value}
							/>
							<UiButton
								data-action="refresh-list"
								loading={library.loading.value}
								disabled={library.locked.value}
								onClick={library.refresh}
							>
								刷新列表
							</UiButton>
							<UiButton
								variant="primary"
								data-action="new-template"
								disabled={library.locked.value}
								onClick={page.create}
							>
								新建模板
							</UiButton>
						</div>
					</header>
					<ArchiveImport state={library.importer} reviewLabel="核对模板列表" />
					<nav class="article-list-modes" aria-label="模板列表范围">
						<UiButton
							data-action="view-active"
							aria-pressed={!library.deletedMode.value}
							disabled={library.locked.value}
							onClick={() => {
								void library.switchMode(false);
							}}
						>
							模板
						</UiButton>
						<UiButton
							data-action="view-deleted"
							aria-pressed={library.deletedMode.value}
							disabled={library.locked.value}
							onClick={() => {
								void library.switchMode(true);
							}}
						>
							已删除
						</UiButton>
					</nav>
					{library.deletedMode.value && (
						<UiNotice message="已删除模板的正文和图片引用仍保留。点击名称只读查看，恢复后可重新打开编辑。" />
					)}
					{library.message.value && (
						<UiNotice tone="success" message={library.message.value} />
					)}
					{library.exportFallback.value && (
						<UiButton
							disabled={!!library.exporting.value}
							onClick={library.backupSavedBody}
						>
							仅下载正文 HTML（不含图片文件）
						</UiButton>
					)}
					{library.articleTarget.value && (
						<DocumentNameDialog
							title="从模板新建文章"
							label="文章名称"
							confirmText="创建并打开"
							modelValue={library.articleName.value}
							onUpdate:modelValue={(value: string) => {
								library.articleName.value = value;
							}}
							busy={library.creatingArticle.value}
							error={library.articleError.value}
							onClose={library.cancelArticle}
							onConfirm={library.confirmArticle}
						>
							<p>
								使用模板“{library.articleTarget.value.name}
								”的已保存版本创建独立文章并打开，保留结构、排版和图片。之后修改文章或模板互不影响。
							</p>
							{page.draft.hasUnsavedEditing('article') && (
								<p>
									当前还有未保存的文章输入。创建并打开会替换当前编辑内容；取消可继续保留，也可先保存草稿再创建。
								</p>
							)}
						</DocumentNameDialog>
					)}
					{library.actionError.value && (
						<UiNotice tone="error" message={library.actionError.value} />
					)}
					{library.deleteTarget.value && (
						<UiDialog
							title="删除模板？"
							busy={library.busy.value}
							onClose={library.cancelDelete}
						>
							{{
								default: () => {
									return (
										<>
											<p>
												“{library.deleteTarget.value!.name}
												”将移入“已删除”，模板文件和图片仍保留，可随时恢复。
											</p>
											<p>当前未保存的模板输入和其他文档不会被删除。</p>
											{library.deleteError.value && (
												<UiNotice
													tone="error"
													message={library.deleteError.value}
												/>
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
												disabled={library.busy.value}
												onClick={library.cancelDelete}
											>
												取消
											</button>
											<UiButton
												data-action="confirm-delete"
												variant="primary"
												loading={!!library.mutating.value}
												disabled={library.busy.value}
												onClick={library.confirmDelete}
											>
												确认删除
											</UiButton>
										</>
									);
								},
							}}
						</UiDialog>
					)}
					{library.pendingOpen.value && (
						<UiDialog
							title="替换当前模板？"
							busy={library.busy.value}
							onClose={library.cancelOpen}
						>
							{{
								default: () => {
									return (
										<p>
											打开“{library.pendingOpen.value!.name}
											”会替换当前未保存的模板输入。取消可继续保留当前内容，文章不受影响。
										</p>
									);
								},
								actions: () => {
									return (
										<>
											<button
												type="button"
												class="ui-button ui-button--secondary"
												data-dialog-cancel
												disabled={library.busy.value}
												onClick={library.cancelOpen}
											>
												取消
											</button>
											<UiButton
												data-action="confirm-open"
												variant="primary"
												disabled={library.busy.value}
												onClick={library.confirmOpen}
											>
												读取并替换
											</UiButton>
										</>
									);
								},
							}}
						</UiDialog>
					)}
					<div
						class={[
							'articles-layout',
							{ 'has-preview': library.preview.selected.value },
						]}
					>
						<div class="articles-list-column">
							{library.loading.value ? (
								<UiState kind="loading" description="正在读取模板列表…" />
							) : library.loadError.value ? (
								<UiState kind="error" description={library.loadError.value}>
									<UiButton onClick={library.refresh}>重新读取</UiButton>
								</UiState>
							) : (
								<>
									{library.data.value.templates.length ? (
										<section
											class="article-list"
											aria-label={
												library.deletedMode.value
													? '已删除模板'
													: '已保存模板'
											}
										>
											<div class="article-list-caption">
												{library.data.value.templates.length} 份模板 · 按
												{library.deletedMode.value ? '删除' : '最近修改'}
												时间排序
											</div>
											{library.data.value.templates.map((item) => {
												return (
													<article
														class={[
															'article-row',
															{
																'is-selected':
																	library.preview.selected.value
																		?.id === item.id,
															},
														]}
														key={item.id}
														data-template-id={item.id}
													>
														<div class="article-row-content">
															<h2>
																<button
																	type="button"
																	class="article-name"
																	data-action="select-preview"
																	aria-expanded={
																		library.preview.selected
																			.value?.id === item.id
																	}
																	aria-controls="template-list-preview"
																	disabled={library.locked.value}
																	onClick={() => {
																		void library.preview.select(
																			item,
																		);
																	}}
																>
																	{item.name}
																</button>
															</h2>
															{item.title && (
																<p class="article-preview-title">
																	预览标题：{item.title}
																</p>
															)}
															<p class="article-dates">
																修改于{' '}
																<time datetime={item.updatedAt}>
																	{time(item.updatedAt)}
																</time>
																{item.deletedAt && (
																	<>
																		{' '}
																		· 删除于{' '}
																		<time
																			datetime={
																				item.deletedAt
																			}
																		>
																			{time(item.deletedAt)}
																		</time>
																	</>
																)}
															</p>
														</div>
														<div class="articles-actions">
															{library.deletedMode.value ? (
																<UiButton
																	data-action="restore"
																	disabled={library.locked.value}
																	loading={
																		library.mutating.value ===
																		item.id
																	}
																	onClick={() => {
																		void library.mutate(
																			item,
																			'restore',
																		);
																	}}
																>
																	恢复模板
																</UiButton>
															) : (
																<>
																	<UiButton
																		data-action="export-package"
																		disabled={
																			library.locked.value
																		}
																		loading={
																			library.exporting
																				.value === item.id
																		}
																		onClick={() => {
																			return library.exportTemplate(
																				item,
																			);
																		}}
																	>
																		导出文档包
																	</UiButton>
																	<UiButton
																		data-action="create-article"
																		variant="primary"
																		disabled={
																			library.locked.value
																		}
																		onClick={() => {
																			return library.beginArticle(
																				item,
																			);
																		}}
																	>
																		从模板新建文章
																	</UiButton>
																	<UiButton
																		data-action="open"
																		disabled={
																			library.locked.value
																		}
																		loading={
																			library.opening
																				.value === item.id
																		}
																		onClick={() => {
																			void library.requestOpen(
																				item,
																			);
																		}}
																	>
																		打开模板
																	</UiButton>
																	<UiButton
																		data-action="rename"
																		disabled={
																			library.locked.value
																		}
																		onClick={() => {
																			return library.startRename(
																				item,
																			);
																		}}
																	>
																		重命名
																	</UiButton>
																	<UiButton
																		data-action="duplicate"
																		disabled={
																			library.locked.value
																		}
																		loading={
																			library.mutating
																				.value === item.id
																		}
																		onClick={() => {
																			void library.mutate(
																				item,
																				'copy',
																			);
																		}}
																	>
																		复制副本
																	</UiButton>
																	<UiButton
																		data-action="delete"
																		disabled={
																			library.locked.value
																		}
																		class="article-delete-button"
																		onClick={() => {
																			return library.requestDelete(
																				item,
																			);
																		}}
																	>
																		删除
																	</UiButton>
																</>
															)}
														</div>
														{library.renameTarget.value?.id ===
															item.id && (
															<form
																class="article-rename"
																onSubmit={(event) => {
																	event.preventDefault();
																	void library.rename();
																}}
																onKeydown={(event) => {
																	if (event.key === 'Escape') {
																		event.preventDefault();
																		library.cancelRename();
																	}
																}}
															>
																<label for="template-rename-name">
																	新的模板名称
																</label>
																<div class="article-rename-controls">
																	<input
																		ref={renameInput}
																		id="template-rename-name"
																		name="template-rename-name"
																		value={
																			library.renameName.value
																		}
																		maxlength={120}
																		disabled={
																			library.busy.value
																		}
																		aria-invalid={
																			!!library.renameError
																				.value
																		}
																		aria-describedby={
																			library.renameError
																				.value
																				? 'template-rename-error'
																				: undefined
																		}
																		onInput={(event) => {
																			library.renameName.value =
																				(
																					event.target as HTMLInputElement
																				).value;
																		}}
																	/>
																	<button
																		type="submit"
																		class="ui-button ui-button--primary"
																		disabled={
																			library.busy.value
																		}
																	>
																		保存名称
																	</button>
																	<UiButton
																		disabled={
																			library.renaming.value
																		}
																		onClick={
																			library.cancelRename
																		}
																	>
																		取消
																	</UiButton>
																</div>
																{library.renameError.value && (
																	<p
																		id="template-rename-error"
																		role="alert"
																	>
																		{library.renameError.value}
																	</p>
																)}
															</form>
														)}
													</article>
												);
											})}
										</section>
									) : (
										<UiState
											kind="empty"
											title={
												library.deletedMode.value
													? '没有已删除的模板'
													: '还没有保存的模板'
											}
											description={
												library.deletedMode.value
													? '删除的模板会保留在这里，供查看和恢复。'
													: '新建模板并保存后，就能在这里找到它。'
											}
										/>
									)}
									{library.data.value.issues.length > 0 && (
										<section class="article-issues" aria-label="无法读取的模板">
											<h2>
												{library.data.value.issues.length}{' '}
												份模板暂时无法读取
											</h2>
											<p>其他模板可以继续使用，异常文件仍保留。</p>
											<ul>
												{library.data.value.issues.map((issue) => {
													return (
														<li key={issue.id}>
															<code>{issue.id}</code>
															<span>{issue.message}</span>
														</li>
													);
												})}
											</ul>
										</section>
									)}
								</>
							)}
							{page.session.available.template && (
								<p>
									<RouterLink
										class="template-continue"
										to={page.editorLink.value}
									>
										继续当前编辑：{page.draft.titles.template || '未命名模板'}
									</RouterLink>
								</p>
							)}
							<details class="template-link">
								<summary>通过模板编辑链接打开</summary>
								<form
									onSubmit={(event) => {
										event.preventDefault();
										void page.open();
									}}
								>
									<label>
										模板编辑链接
										<input
											type="text"
											name="template-link"
											value={page.link.value}
											onInput={(event) => {
												page.link.value = (
													event.target as HTMLInputElement
												).value;
											}}
											placeholder="粘贴本站模板的编辑链接"
										/>
									</label>
									{page.error.value && (
										<UiNotice tone="error" message={page.error.value} />
									)}
									<button
										type="submit"
										class="ui-button ui-button--secondary"
										disabled={library.locked.value}
									>
										打开模板
									</button>
								</form>
							</details>
						</div>
						{library.preview.selected.value && (
							<aside
								ref={panel}
								id="template-list-preview"
								class="article-list-preview"
								tabindex={-1}
								aria-labelledby="template-preview-heading"
								aria-busy={library.preview.loading.value}
								onKeydown={(event) => {
									if (event.key === 'Escape') {
										event.preventDefault();
										library.preview.close();
									}
								}}
							>
								<div class="article-list-preview-heading">
									<h2 id="template-preview-heading">
										{library.preview.selected.value.name}
									</h2>
									<UiButton onClick={library.preview.close}>收起</UiButton>
								</div>
								<p>
									{library.deletedMode.value
										? '已删除模板，只读查看。'
										: '服务器保存版本。'}
									{library.preview.selected.value.deletedAt
										? `删除于 ${time(library.preview.selected.value.deletedAt)}`
										: `保存于 ${time(library.preview.selected.value.updatedAt)}`}
								</p>
								{library.preview.loading.value ? (
									<UiState kind="loading" description="正在读取模板预览…" />
								) : library.preview.error.value ? (
									<UiState kind="error" description={library.preview.error.value}>
										<UiButton onClick={library.preview.retry}>
											重新读取
										</UiButton>
									</UiState>
								) : (
									library.preview.document.value && (
										<PhonePreview
											key={library.preview.document.value.id}
											html={library.preview.document.value.content}
											title={
												library.preview.document.value.title ||
												library.preview.document.value.name
											}
											author={
												library.preview.document.value.author || undefined
											}
											date={
												library.preview.document.value.previewDate ||
												undefined
											}
											hint="正文与元信息来自服务器模板；手机界面为预览示意。"
											footer={
												library.deletedMode.value
													? '以上为已删除模板的只读阅读效果'
													: '以上为已保存模板的阅读效果'
											}
										/>
									)
								)}
							</aside>
						)}
					</div>
				</div>
			);
		};
	},
});
