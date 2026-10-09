import { defineComponent } from 'vue';
import { RouterLink } from 'vue-router';
import RichTextEditor from '../../component/editor/rich-text-editor';
import UiButton from '../../component/ui/button';
import UiNotice from '../../component/ui/notice';
import PhonePreview from '../../component/preview/phone-preview';
import { useEditorPage } from './editor.store';
import './editor.scss';

export default defineComponent({
  name: 'EditorPage',
  setup() {
    const page = useEditorPage();
    return () => (
      <div class={['editor-page', { 'editor-page--split': page.previewOpen.value }]}>
        <div class="editor-page-heading">
          <div>
            <span class="eyebrow">专注内容，慢慢排版</span>
            <h1>{page.title.value}</h1>
          </div>
          <div class="editor-page-actions">
            <UiButton
              variant={page.previewOpen.value ? 'secondary' : 'primary'}
              aria-expanded={page.previewOpen.value}
              aria-controls="editor-preview-panel"
              onClick={() => {
                page.previewOpen.value = !page.previewOpen.value;
              }}
            >
              {page.previewOpen.value ? '收起预览' : '即时预览'}
            </UiButton>
            <UiButton data-action="save" disabled>
              保存即将开放
            </UiButton>
          </div>
        </div>
        <nav class="content-kind" aria-label="内容类型">
          {(['article', 'template'] as const).map((value) => (
            <RouterLink
              key={value}
              to={page.kindLink(value)}
              class={{ 'is-active': page.kind.value === value }}
              aria-current={page.kind.value === value ? 'page' : 'false'}
            >
              {value === 'article' ? '文章' : '模板'}
            </RouterLink>
          ))}
        </nav>
        <div class={['editor-workspace', { 'editor-workspace--split': page.previewOpen.value }]}>
          <div class="editor-column">
            <UiNotice message="当前标题与正文只在本次页面会话中保留；刷新前请另行备份，文章保存功能将在后续开放。" />
            <label class="document-title-field">
              <span>{page.kind.value === 'template' ? '模板标题' : '文章标题'}</span>
              <input
                name="document-title"
                type="text"
                value={page.documentTitle.value}
                placeholder={page.kind.value === 'template' ? '请输入模板标题' : '请输入文章标题'}
                onInput={page.updateTitle}
              />
            </label>
            <RichTextEditor
              modelValue={page.html.value}
              onUpdate:modelValue={(html: string) => {
                page.html.value = html;
              }}
            />
            <p class="editor-footnote">
              支持基础编辑与带格式粘贴。图片上传和跨平台复制仍需后续接入。
            </p>
          </div>
          {page.previewOpen.value && (
            <aside class="editor-preview-panel" id="editor-preview-panel" aria-label="即时预览面板">
              <div class="preview-panel-heading">
                <h2>阅读效果</h2>
                <span>实时同步</span>
              </div>
              <PhonePreview html={page.html.value} title={page.previewTitle.value} />
            </aside>
          )}
        </div>
      </div>
    );
  },
});
