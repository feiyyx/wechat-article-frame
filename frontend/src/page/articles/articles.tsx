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

export default defineComponent({
	name: 'ArticlesPage',
	setup() {
		const page = useArticlesPage();
		const renameInput = ref<HTMLInputElement>();
		const cancelButton = ref<HTMLButtonElement>();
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
		return () => {
			const disabled = page.busy.value || Boolean(page.pendingAction.value);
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
										<section aria-label="已保存文章" class="article-list">
											<div class="article-list-caption">
												<span>
													{page.data.value.articles.length} 篇文章
												</span>
												<span>按最近修改排序</span>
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
															<span class="article-status">草稿</span>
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
																	disabled={
																		page.renaming.value ||
																		Boolean(
																			page.opening.value,
																		) ||
																		Boolean(
																			page.pendingAction
																				.value,
																		)
																	}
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
																修改于{' '}
																<time datetime={article.updatedAt}>
																	{articleTime(article.updatedAt)}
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
																data-action="rename"
																disabled={disabled}
																onClick={() => {
																	page.startRename(article);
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
																	void page.requestAction({
																		kind: 'open',
																		article,
																	});
																}}
															>
																打开文章
															</UiButton>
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
											title="还没有保存的文章"
											description="新建一篇文章，保存后就能在这里找到它。"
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
										<span class="eyebrow">已保存文章预览</span>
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
												保存于{' '}
												<time
													datetime={page.preview.document.value.updatedAt}
												>
													{articleTime(
														page.preview.document.value.updatedAt,
													)}
												</time>
											</p>
											<PhonePreview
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
												hint="展示最近保存的正文；空作者和日期使用示意值。"
												footer="以上为最近保存版本的阅读效果"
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
