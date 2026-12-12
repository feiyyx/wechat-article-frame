import { defineComponent } from 'vue';
import { RouterLink } from 'vue-router';
import PhonePreview from '../../component/preview/phone-preview';
import UiNotice from '../../component/ui/notice';
import UiState from '../../component/ui/state';
import UiButton from '../../component/ui/button';
import { usePreviewPage } from './preview.store';
import './preview.scss';

export default defineComponent({
	name: 'PreviewPage',
	setup() {
		const page = usePreviewPage();
		return () => {
			const snapshot = page.snapshot.value;
			return (
				<div class="preview-page">
					<div class="preview-page-heading">
						<div>
							<span class="eyebrow">把阅读效果看清楚</span>
							<h1>{page.title.value}</h1>
						</div>
						<div class="preview-page-actions">
							<RouterLink class="preview-list-link" to="/articles">
								返回文章列表
							</RouterLink>
							{page.editorLink.value && (
								<RouterLink class="preview-edit-link" to={page.editorLink.value}>
									{page.editorLabel.value}
								</RouterLink>
							)}
						</div>
					</div>
					{!page.savedMode.value && (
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
					)}
					{page.loading.value ? (
						<UiState kind="loading" description="正在读取已保存文章…" />
					) : page.error.value ? (
						<UiState
							kind="error"
							title={
								page.errorCode.value === 'INVALID_ID'
									? '文章链接无效'
									: ['ARTICLE_NOT_FOUND', 'ARTICLE_DELETED'].includes(
											page.errorCode.value,
										)
											? '文章不存在或已删除'
											: '文章预览读取失败'
							}
							description={page.error.value}
						>
							<UiButton
								onClick={() => {
									void page.retry();
								}}
							>
								重新读取
							</UiButton>
						</UiState>
					) : snapshot ? (
						<>
							<UiNotice message={page.sourceNotice.value} />
							<div class="standalone-preview" aria-label="只读文档预览">
								<PhonePreview
									key={snapshot.kind}
									html={snapshot.html}
									title={snapshot.title}
									author={snapshot.author}
									date={snapshot.date}
									hint={
										snapshot.source === 'saved'
											? '正文与元信息来自已保存文章；手机界面为预览示意。'
											: '正文与元信息来自当前草稿；手机界面为预览示意。'
									}
									footer={
										snapshot.source === 'saved'
											? '以上为已保存文章的阅读效果'
											: '以上为当前草稿的阅读效果'
									}
								/>
							</div>
						</>
					) : (
						<UiState
							kind="empty"
							title="当前会话草稿不可用"
							description="此页没有可预览的会话草稿。刷新或重新打开后，请返回编辑器选择可用的本机恢复快照，或从文章列表打开已保存文章。"
						/>
					)}
				</div>
			);
		};
	},
});
