import { defineComponent } from 'vue';
import { RouterLink } from 'vue-router';
import PhonePreview from '../../component/preview/phone-preview';
import UiNotice from '../../component/ui/notice';
import { usePreviewPage } from './preview.store';
import './preview.scss';

export default defineComponent({
	name: 'PreviewPage',
	setup() {
		const page = usePreviewPage();
		return () => {
			return (
				<div class="preview-page">
					<div class="preview-page-heading">
						<div>
							<span class="eyebrow">把阅读效果看清楚</span>
							<h1>{page.title.value}</h1>
						</div>
						<RouterLink class="preview-edit-link" to={page.editorLink.value}>
							返回编辑 →
						</RouterLink>
					</div>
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
					<UiNotice message="此处展示当前会话的草稿；已保存文章请返回其编辑链接重新打开。" />
					<div class="standalone-preview">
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
					</div>
				</div>
			);
		};
	},
});
