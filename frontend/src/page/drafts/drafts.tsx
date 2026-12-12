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
import UiDialog from '../../component/ui/dialog';
import PhonePreview from '../../component/preview/phone-preview';
import { useDraftsPage, draftName, draftTime } from './drafts.store';
import '../articles/articles.scss';
import './drafts.scss';

export default defineComponent({
	name: 'DraftsPage',
	setup() {
		const page = useDraftsPage();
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
							`[data-draft-id="${previous}"] [data-action="select-preview"]`,
						)
						?.focus();
				}
			},
		);
		watch(page.deletedMode, async (deleted) => {
			await nextTick();
			root.value
				?.querySelector<HTMLButtonElement>(
					deleted ? '[data-action="view-deleted"]' : '[data-action="view-active"]',
				)
				?.focus();
		});
		watch(page.deleteTarget, async (target, previous) => {
			if (!target && previous) {
				await nextTick();
				(
					root.value?.querySelector<HTMLButtonElement>(
						`[data-draft-id="${previous.id}"] [data-action="delete"]`,
					) ??
					root.value?.querySelector<HTMLButtonElement>('[data-action="view-deleted"]')
				)?.focus();
			}
		});
		return () => {
			const disabled =
				page.busy.value || Boolean(page.pendingAction.value || page.deleteTarget.value);
			const selected = page.preview.selected.value;
			const document = page.preview.document.value;
			return (
				<div
					ref={root}
					class={['drafts-page', 'articles-page', { 'articles-page--preview': selected }]}
				>
					{page.deleteTarget.value && (
						<UiDialog
							title="删除草稿？"
							busy={Boolean(page.mutating.value)}
							onClose={page.cancelDelete}
						>
							{{
								default: () => {
									return (
										<>
											<p>
												“{draftName(page.deleteTarget.value!)}
												”将移入“已删除”，文件、正文和图片引用仍保留，可随时恢复。来源文章保持原样。
											</p>
											<p>当前未保存的编辑内容也会保留。</p>
											{page.deleteError.value && (
												<UiNotice
													tone="error"
													message={page.deleteError.value}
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
												disabled={Boolean(page.mutating.value)}
												onClick={page.cancelDelete}
											>
												取消
											</button>
											<UiButton
												data-action="confirm-delete"
												class="article-delete-button"
												loading={Boolean(page.mutating.value)}
												onClick={page.deleteDraft}
											>
												确认删除
											</UiButton>
										</>
									);
								},
							}}
						</UiDialog>
					)}
					{page.pendingAction.value && (
						<UiDialog title="替换当前编辑内容？" onClose={page.cancelAction}>
							{{
								default: () => {
									return (
										<p>
											{page.pendingAction.value!.kind === 'new'
												? '新建文章'
												: `打开“${draftName(page.pendingAction.value!.document)}”`}
											会替换当前未保存修改。取消可继续保留当前内容。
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
												onClick={page.cancelAction}
											>
												取消
											</button>
											<UiButton
												variant="primary"
												data-action="confirm-open"
												onClick={page.confirmAction}
											>
												放弃修改并继续
											</UiButton>
										</>
									);
								},
							}}
						</UiDialog>
					)}
					<header class="articles-heading">
						<div>
							<span class="eyebrow">文章工作台</span>
							<h1>草稿列表</h1>
							<p>保存写作进度，从上次停下的地方继续。</p>
						</div>
						<div class="articles-actions">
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
					<nav class="article-list-modes" aria-label="草稿列表范围">
						<UiButton
							data-action="view-active"
							aria-pressed={!page.deletedMode.value}
							disabled={disabled}
							onClick={() => {
								void page.switchMode(false);
							}}
						>
							草稿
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
						<UiNotice message="已删除草稿的正文和图片引用仍保留。点击名称可只读查看，恢复并重新打开后继续编辑。" />
					)}
					{page.message.value && <UiNotice tone="success" message={page.message.value} />}
					{page.actionError.value && (
						<UiNotice tone="error" message={page.actionError.value} />
					)}
					<div class={['articles-layout', { 'has-preview': selected }]}>
						<div class="articles-list-column">
							{page.loading.value ? (
								<UiState
									kind="loading"
									title="正在读取草稿列表"
									description="请稍候…"
								/>
							) : page.loadError.value ? (
								<UiState
									kind="error"
									title="草稿列表读取失败"
									description={page.loadError.value}
								>
									<UiButton onClick={page.refresh}>重试</UiButton>
								</UiState>
							) : (
								<>
									{page.rows.value.length ? (
										<section
											class="article-list"
											aria-label={
												page.deletedMode.value ? '已删除草稿' : '已保存草稿'
											}
										>
											<div class="article-list-caption">
												<span>{page.rows.value.length} 份草稿</span>
												<span>
													{page.deletedMode.value
														? '按删除时间排序'
														: '按最近保存排序'}
												</span>
											</div>
											{page.rows.value.map(({ document, retained }) => {
												return (
													<article
														key={document.id}
														data-draft-id={document.id}
														data-retained={retained}
														class={[
															'article-row',
															{
																'is-selected':
																	selected?.id === document.id,
															},
														]}
													>
														<div class="article-row-content">
															<span
																class={[
																	'article-status',
																	{
																		'draft-retained-badge':
																			retained,
																	},
																]}
															>
																{page.deletedMode.value
																	? '已删除'
																	: retained
																		? '保留副本'
																		: document.sourceArticleId
																			? '当前草稿'
																			: '独立草稿'}
															</span>
															<h2>
																<button
																	type="button"
																	class="article-name"
																	data-action="select-preview"
																	disabled={disabled}
																	aria-expanded={
																		selected?.id === document.id
																	}
																	aria-controls={
																		selected
																			? 'draft-list-preview'
																			: undefined
																	}
																	onClick={() => {
																		void page.preview.select(
																			document,
																		);
																	}}
																>
																	{draftName(document)}
																</button>
															</h2>
															<p class="draft-source">
																{page.sourceDescription(document)}
															</p>
															<p class="article-dates">
																<span>
																	{page.deletedMode.value
																		? '删除于'
																		: '最近保存于'}{' '}
																	<time
																		datetime={
																			document.deletedAt ||
																			document.updatedAt
																		}
																	>
																		{draftTime(
																			document.deletedAt ||
																			document.updatedAt,
																		)}
																	</time>
																</span>
																<span>
																	创建于{' '}
																	<time
																		datetime={
																			document.createdAt
																		}
																	>
																		{draftTime(
																			document.createdAt,
																		)}
																	</time>
																</span>
															</p>
															{retained && (
																<p class="draft-retained-note">
																	保留原副本，复制到新文章后可继续创作。
																</p>
															)}
														</div>
														<div class="articles-actions">
															{page.deletedMode.value ? (
																<UiButton
																	data-action="restore"
																	variant="primary"
																	disabled={disabled}
																	loading={
																		page.mutating.value ===
																		document.id
																	}
																	onClick={() => {
																		void page.restore(document);
																	}}
																>
																	恢复草稿
																</UiButton>
															) : (
																<>
																	<UiButton
																		data-action={
																			retained
																				? 'copy'
																				: 'open'
																		}
																		variant="primary"
																		disabled={disabled}
																		loading={
																			page.opening.value ===
																			document.id
																		}
																		onClick={() => {
																			void page.requestAction(
																				{
																					kind: retained
																						? 'copy'
																						: 'open',
																					document,
																				},
																			);
																		}}
																	>
																		{retained
																			? '作为新文章编辑'
																			: '继续编辑'}
																	</UiButton>
																	<UiButton
																		data-action="delete"
																		class="article-delete-button"
																		disabled={disabled}
																		onClick={() => {
																			page.requestDelete(
																				document,
																			);
																		}}
																	>
																		删除
																	</UiButton>
																</>
															)}
														</div>
													</article>
												);
											})}
										</section>
									) : (
										<UiState
											kind="empty"
											title={
												page.deletedMode.value
													? '没有已删除草稿'
													: '还没有服务器草稿'
											}
											description={
												page.deletedMode.value
													? '删除的草稿会出现在这里，恢复后可继续编辑。'
													: '在写文章页点击“保存草稿”，保存后可从这里继续编辑。'
											}
										/>
									)}
									{page.data.value.issues.length > 0 && (
										<section class="article-issues" aria-label="异常草稿">
											<h2>部分草稿无法读取</h2>
											<p>这些文件保持原样，其他健康草稿仍可继续编辑。</p>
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
						{selected && (
							<aside
								id="draft-list-preview"
								ref={previewPanel}
								class="article-list-preview"
								role="region"
								aria-label="草稿只读预览"
								tabindex={-1}
								onKeydown={(event) => {
									if (event.key === 'Escape') {
										page.preview.close();
									}
								}}
							>
								<div class="article-list-preview-heading">
									<div>
										<span class="eyebrow">
											{selected.deletedAt
												? '已删除草稿 · 只读'
												: '服务器草稿 · 只读'}
										</span>
										<h2>{draftName(selected)}</h2>
									</div>
									<UiButton
										data-action="close-preview"
										onClick={page.preview.close}
									>
										关闭
									</UiButton>
								</div>
								{page.preview.loading.value ? (
									<UiState
										kind="loading"
										title="正在读取草稿预览"
										description="请稍候…"
									/>
								) : page.preview.error.value ? (
									<UiState
										kind="error"
										title="草稿预览读取失败"
										description={page.preview.error.value}
									>
										<UiButton onClick={page.preview.retry}>重试</UiButton>
									</UiState>
								) : (
									document && (
										<>
											<p class="article-preview-saved-at">
												{document.deletedAt ? '删除于' : '保存于'}{' '}
												{draftTime(
													document.deletedAt || document.updatedAt,
												)}
											</p>
											<DeliveryProof
												key={`proof:${document.id}`}
												source="服务器已保存草稿"
												input={document}
											/>
											<PhonePreview
												key={document.id}
												html={document.content}
												title={
													document.title || document.name || '未命名草稿'
												}
												author={document.author || '文章工作台'}
												date={document.previewDate || ''}
												hint="当前展示服务器已保存的草稿，未保存编辑不会出现在这里。"
												footer="以上为服务器草稿的只读阅读效果"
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
