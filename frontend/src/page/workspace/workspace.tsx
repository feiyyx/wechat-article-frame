import { defineComponent } from 'vue';
import { RouterLink } from 'vue-router';
import UiButton from '../../component/ui/button';
import UiNotice from '../../component/ui/notice';
import UiState from '../../component/ui/state';
import { useWorkspacePage } from './workspace.store';
import './workspace.scss';

export default defineComponent({
  name: 'WorkspacePage',
  setup() {
    const page = useWorkspacePage();
    return () => (
      <div class="workspace-page">
        <div class="workspace-page-heading">
          <div>
            <span class="eyebrow">文章工作台</span>
            <h1>{page.title.value}</h1>
          </div>
          <UiButton disabled>{page.actionLabel.value}</UiButton>
        </div>
        {page.supportsKind.value && (
          <nav class="content-kind" aria-label="内容类型">
            {(['article', 'template'] as const).map((value) => (
              <RouterLink
                key={value}
                to={page.kindLink(value)}
                aria-current={page.kind.value === value ? 'page' : 'false'}
                class={{ 'is-active': page.kind.value === value }}
              >
                {value === 'article' ? '文章' : '模板'}
              </RouterLink>
            ))}
          </nav>
        )}
        <UiNotice message="页面入口已就绪，具体内容功能将陆续开放。" />
        <UiState
          kind="pending"
          title={`${page.title.value}即将开放`}
          description={page.description.value}
        >
          <RouterLink class="workspace-back-link" to="/">
            返回首页
          </RouterLink>
        </UiState>
      </div>
    );
  },
});
