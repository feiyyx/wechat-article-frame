import DeliveryProof from '../../component/editor/delivery-proof';
import {
	defineComponent,
	nextTick,
	ref,
	watch,
} from 'vue';
import UiButton from '../../component/ui/button';
import UiNotice from '../../component/ui/notice';
import UiState from '../../component/ui/state';
import PhonePreview from '../../component/preview/phone-preview';
import { useArticlesPage, articleTime } from './articles.store';
import './articles.scss';
import ArchiveImport, { ArchiveImportButton } from '../../component/editor/archive-import';

export default defineComponent({
	name: 'ArticlesPage',
	setup() {
		const page = useArticlesPage();
		const renameInput = ref<HTMLInputElement>();
		const cancelButton = ref<HTMLButtonElement>();
		const deleteCancel = ref<HTMLButtonElement>();
		const root = ref<HTMLElement>();
		const previewPanel = ref<HTMLElement>();
		watch(
			() => {
				return page.preview.selected.value?.id;
			},
			async (id, previous) => {
				await nextTick();
				if (id) {
					previewPanel.value?.focus({ preventScroll: window.innerWidth > 1000 });
				} else if (previous) {
					root.value
						?.querySelector<HTMLButtonElement>(
							`[data-article-id="${previous}"] [data-action="select-preview"]`,
						)
						?.focus();
				}
			},
		);
		watch(page.renameTarget, async (target) => {
			if (target) {
				await nextTick();
				renameInput.value?.focus();
				renameInput.value?.select();
			}
		});
		watch(page.pendingAction, async (action) => {
			if (action) {
				await nextTick();
				cancelButton.value?.focus();
			}
		});
		watch(page.deleteTarget, async (target, previous) => {
			await nextTick();
			if (target) {
				deleteCancel.value?.focus();
			} else if (previous) {
				const button =
					root.value?.querySelector<HTMLButtonElement>(
						`[data-article-id="${previous.id}"] [data-action="delete"]`,
					) ??
					root.value?.querySelector<HTMLButtonElement>('[data-action="view-active"]');
				button?.focus();
			}
		});
		watch(page.deletedMode, async (deleted) => {
			await nextTick();
			root.value
				?.querySelector<HTMLButtonElement>(
					deleted ? '[data-action="view-deleted"]' : '[data-action="view-active"]',
				)
				?.focus();
		});
		return () => {
			const disabled =
				page.busy.value ||
				Boolean(page.pendingAction.value) ||
				Boolean(page.deleteTarget.value);
			return (
				<div
					ref={root}
					class={[
						'articles-page',
						{ 'articles-page--preview': page.preview.selected.value },
					]}
				>
					<header class="articles-heading">
						<div>
							<span class="eyebrow">文章工作台</span>
							<h1>文章列表</h1>
							<p>从这里继续创作，找到最近保存的文章。</p>
						</div>
						<div class="articles-actions">
							<ArchiveImportButton
								state={page.importer}
								disabled={disabled || Boolean(page.exporting.value)}
							/>
							<UiButton
								data-action="refresh-list"
								disabled={disabled}
								loading={page.loading.value}
								onClick={page.refresh}
							>
								刷新列表
							</UiButton>
							<UiButton
								data-action="new-article"
								variant="primary"
								disabled={disabled}
								onClick={() => {
									void page.requestAction({ kind: 'new' });
								}}
							>
								新建文章
							</UiButton>
						</div>
					</header>
					<ArchiveImport state={page.importer} reviewLabel="核对文章列表" />
					<nav class="article-list-modes" aria-label="文章列表范围">
						<UiButton
							data-action="view-active"
							aria-pressed={!page.deletedMode.value}
							disabled={disabled}
							onClick={() => {
								void page.switchMode(false);
							}}
						>
							文章
						</UiButton>
						<UiButton
							data-action="view-deleted"
							aria-pressed={page.deletedMode.value}
							disabled={disabled}
							onClick={() => {
								void page.switchMode(true);
							}}
						>
							已删除
						</UiButton>
					</nav>
					{page.deletedMode.value && (
						<UiNotice message="已删除文章的正文和图片引用仍保留。可点击名称只读查看，恢复后继续编辑。" />
					)}
					{page.deleteTarget.value && (
						<section
							class="article-confirm"
							role="alertdialog"
							aria-labelledby="article-delete-title"
							aria-describedby="article-delete-description"
							onKeydown={(event) => {
								if (event.key === 'Escape') {
									event.preventDefault();
									page.cancelDelete();
								}
							}}
						>
							<h2 id="article-delete-title">删除文章？</h2>
							<p id="article-delete-description">
								“{page.deleteTarget.value.name}
								”将移入“已删除”列表，文件和图片仍保留，可随时恢复。当前未保存内容也会保留。
							</p>
							<div class="articles-actions">
								<button
									ref={deleteCancel}
									type="button"
									class="ui-button ui-button--secondary"
									disabled={Boolean(page.mutating.value)}
									onClick={page.cancelDelete}
								>
									取消
								</button>
								<UiButton
									class="article-delete-button"
									data-action="confirm-delete"
									loading={Boolean(page.mutating.value)}
									onClick={page.deleteArticle}
								>
									确认删除
								</UiButton>
							</div>
							{page.deleteError.value && <p role="alert">{page.deleteError.value}</p>}
						</section>
					)}
					{page.pendingAction.value && (
						<section
							class="article-confirm"
							role="alertdialog"
							aria-labelledby="article-confirm-title"
							aria-describedby="article-confirm-description"
						>
							<h2 id="article-confirm-title">保留当前草稿？</h2>
							<p id="article-confirm-description">
								{page.pendingAction.value.kind === 'new'
									? '新建文章'
									: `打开“${page.pendingAction.value.article.name}”`}
								会替换当前未保存的草稿。
							</p>
							<div class="articles-actions">
								<button
									ref={cancelButton}
									type="button"
									class="ui-button ui-button--secondary"
									onClick={() => {
										page.pendingAction.value = null;
									}}
								>
									取消
								</button>
								<UiButton variant="primary" onClick={page.confirmAction}>
									放弃草稿并继续
								</UiButton>
							</div>
						</section>
					)}
					{page.message.value && <UiNotice tone="success" message={page.message.value} />}
					{page.actionError.value && (
						<UiNotice tone="error" message={page.actionError.value} />
					)}
					{page.exportFallback.value && (
						<UiButton
							data-action="export-body-fallback"
							loading={Boolean(page.exporting.value)}
							onClick={page.backupSavedBody}
						>
							仅下载正文 HTML（不含图片文件）
						</UiButton>
					)}
					<div
						class={['articles-layout', { 'has-preview': page.preview.selected.value }]}
					>
						<div class="articles-list-column">
							{page.loading.value ? (
								<UiState
									kind="loading"
									title="正在读取文章列表"
									description="请稍候…"
								/>
							) : page.loadError.value ? (
								<UiState
									kind="error"
									title="文章列表读取失败"
									description={page.loadError.value}
								>
									<UiButton onClick={page.refresh}>重试</UiButton>
								</UiState>
							) : (
								<>
									{page.data.value.articles.length ? (
										<section
											aria-label={
												page.deletedMode.value ? '已删除文章' : '已保存文章'
											}
											class="article-list"
										>
											<div class="article-list-caption">
												<span>
													{page.data.value.articles.length} 篇文章
												</span>
												<span>
													{page.deletedMode.value
														? '按删除时间排序'
														: '按最近修改排序'}
												</span>
											</div>
											{page.data.value.articles.map((article) => {
												return (
													<article
														class={[
															'article-row',
															{
																'is-selected':
																	page.preview.selected.value
																		?.id === article.id,
															},
														]}
														key={article.id}
														data-article-id={article.id}
													>
														<div class="article-row-content">
															{/* Only the deleted scope needs a per-row label; the list
															    itself already says these are saved articles. */}
															{page.deletedMode.value && (
																<span class="article-status">
																	已删除
																</span>
															)}
															<h2>
																<button
																	type="button"
																	class="article-name"
																	data-action="select-preview"
																	aria-expanded={
																		page.preview.selected.value
																			?.id === article.id
																	}
																	aria-controls={
																		page.preview.selected.value
																			? 'article-list-preview'
																			: undefined
																	}
																	disabled={disabled}
																	onClick={() => {
																		void page.preview.select(
																			article,
																		);
																	}}
																>
																	{article.name}
																</button>
															</h2>
															{article.title &&
																article.title !== article.name && (
																<p class="article-preview-title">
																	预览标题：{article.title}
																</p>
															)}
															<p class="article-dates">
																{page.deletedMode.value
																	? '删除于'
																	: '修改于'}{' '}
																<time
																	datetime={
																		article.deletedAt ||
																		article.updatedAt
																	}
																>
																	{articleTime(
																		article.deletedAt ||
																		article.updatedAt,
																	)}
																</time>
																<span>
																	创建于{' '}
																	<time
																		datetime={article.createdAt}
																	>
																		{articleTime(
																			article.createdAt,
																		)}
																	</time>
																</span>
															</p>
														</div>
														<div class="articles-actions">
															<UiButton
																data-action="export-package"
																loading={
																	page.exporting.value ===
																	article.id
																}
																disabled={
																	disabled ||
																	Boolean(page.exporting.value)
																}
																onClick={() => {
																	void page.exportArticle(
																		article,
																	);
																}}
															>
																导出文档包
															</UiButton>
															{page.deletedMode.value ? (
																<UiButton
																	data-action="restore"
																	variant="primary"
																	disabled={disabled}
																	loading={
																		page.mutating.value ===
																		article.id
																	}
																	onClick={() => {
																		void page.mutate(
																			article,
																			true,
																		);
																	}}
																>
																	恢复文章
																</UiButton>
															) : (
																<>
																	<UiButton
																		data-action="duplicate"
																		disabled={disabled}
																		loading={
																			page.mutating.value ===
																			article.id
																		}
																		onClick={() => {
																			void page.mutate(
																				article,
																				false,
																			);
																		}}
																	>
																		复制副本
																	</UiButton>
																	<UiButton
																		data-action="rename"
																		disabled={disabled}
																		onClick={() => {
																			page.startRename(
																				article,
																			);
																		}}
																	>
																		重命名
																	</UiButton>
																	<UiButton
																		data-action="open"
																		variant="primary"
																		disabled={disabled}
																		loading={
																			page.opening.value ===
																			article.id
																		}
																		onClick={() => {
																			void page.requestAction(
																				{
																					kind: 'open',
																					article,
																				},
																			);
																		}}
																	>
																		打开文章
																	</UiButton>
																	<UiButton
																		data-action="delete"
																		class="article-delete-button"
																		disabled={disabled}
																		onClick={() => {
																			page.requestDelete(
																				article,
																			);
																		}}
																	>
																		删除
																	</UiButton>
																</>
															)}
														</div>
														{page.renameTarget.value?.id ===
															article.id && (
															<form
																class="article-rename"
																onSubmit={(event) => {
																	event.preventDefault();
																	void page.rename();
																}}
															>
																<label for="article-rename-name">
																	新的文章名称
																</label>
																<div class="article-rename-controls">
																	<input
																		ref={renameInput}
																		id="article-rename-name"
																		name="rename-name"
																		maxlength={120}
																		value={
																			page.renameName.value
																		}
																		disabled={
																			page.renaming.value
																		}
																		aria-invalid={Boolean(
																			page.renameError.value,
																		)}
																		aria-describedby={
																			page.renameError.value
																				? 'article-rename-error'
																				: undefined
																		}
																		onInput={(event) => {
																			page.renameName.value =
																				(
																					event.target as HTMLInputElement
																				).value;
																		}}
																		onKeydown={(event) => {
																			if (
																				event.key ===
																				'Escape'
																			) {
																				page.cancelRename();
																			}
																		}}
																	/>
																	<button
																		type="submit"
																		class="ui-button ui-button--primary"
																		disabled={
																			page.renaming.value ||
																			page.busy.value
																		}
																		aria-busy={
																			page.renaming.value
																		}
																	>
																		{page.renaming.value
																			? '保存中…'
																			: '保存名称'}
																	</button>
																	<UiButton
																		disabled={
																			page.renaming.value
																		}
																		onClick={page.cancelRename}
																	>
																		取消
																	</UiButton>
																</div>
																{page.renameError.value && (
																	<p
																		id="article-rename-error"
																		role="alert"
																	>
																		{page.renameError.value}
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
												page.deletedMode.value
													? '没有已删除的文章'
													: '还没有保存的文章'
											}
											description={
												page.deletedMode.value
													? '删除的文章会保留在这里，供查看和恢复。'
													: '新建一篇文章，保存后就能在这里找到它。'
											}
										/>
									)}
									{page.data.value.issues.length > 0 && (
										<section class="article-issues" aria-label="无法读取的文章">
											<h2>
												{page.data.value.issues.length} 篇文章暂时无法读取
											</h2>
											<p>其他文章可以继续打开，异常文件仍保留在服务器上。</p>
											<ul>
												{page.data.value.issues.map((issue) => {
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
						</div>
						{page.preview.selected.value && (
							<aside
								ref={previewPanel}
								id="article-list-preview"
								class="article-list-preview"
								aria-labelledby="article-list-preview-heading"
								aria-busy={page.preview.loading.value}
								tabindex={-1}
								onKeydown={(event) => {
									if (event.key === 'Escape') {
										event.preventDefault();
										page.preview.close();
									}
								}}
							>
								<header class="article-list-preview-heading">
									<div>
										<span class="eyebrow">
											{page.deletedMode.value
												? '已删除文章 · 只读预览'
												: '已保存文章预览'}
										</span>
										<h2 id="article-list-preview-heading">
											{page.preview.selected.value.name}
										</h2>
									</div>
									<UiButton
										aria-label="收起文章预览"
										onClick={page.preview.close}
									>
										收起
									</UiButton>
								</header>
								{page.preview.loading.value ? (
									<UiState
										kind="loading"
										title="正在读取文章预览"
										description="正在读取最近保存的版本…"
									/>
								) : page.preview.error.value ? (
									<UiState
										kind="error"
										title="文章预览读取失败"
										description={page.preview.error.value}
									>
										<UiButton onClick={page.preview.retry}>重试预览</UiButton>
									</UiState>
								) : (
									page.preview.document.value && (
										<>
											<p class="article-preview-saved-at">
												{page.deletedMode.value ? '删除于' : '保存于'}{' '}
												<time
													datetime={
														page.preview.document.value.deletedAt ||
														page.preview.document.value.updatedAt
													}
												>
													{articleTime(
														page.preview.document.value.deletedAt ||
														page.preview.document.value.updatedAt,
													)}
												</time>
											</p>
											<DeliveryProof
												key={`proof:${page.preview.document.value.id}`}
												source="服务器已保存文章"
												input={page.preview.document.value}
											/>
											<PhonePreview
												key={page.preview.document.value.id}
												html={page.preview.document.value.content}
												title={
													page.preview.document.value.title ||
													page.preview.document.value.name
												}
												author={
													page.preview.document.value.author || undefined
												}
												date={
													page.preview.document.value.previewDate ||
													undefined
												}
												hint={
													page.deletedMode.value
														? '只读查看删除前的正文；恢复后可继续编辑。'
														: '展示最近保存的正文；空作者和日期使用示意值。'
												}
												footer={
													page.deletedMode.value
														? '以上为已删除文章的只读阅读效果'
														: '以上为最近保存版本的阅读效果'
												}
											/>
										</>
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
