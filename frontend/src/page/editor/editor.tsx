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
              <span>{page.kind.value === 'template' ? '模板名称' : '文章名称'}（预览标题）</span>
              <input
                name="document-title"
                type="text"
                value={page.documentTitle.value}
                placeholder={page.kind.value === 'template' ? '请输入模板名称' : '请输入文章名称'}
                aria-describedby="document-name-help"
                onInput={page.updateTitle}
              />
              <small id="document-name-help">
                名称用于识别文档及手机预览；正文标题请在下方选中文字，通过标题下拉框设置。
              </small>
            </label>
            <RichTextEditor
              modelValue={page.html.value}
              onUpdate:modelValue={(html: string) => {
                page.html.value = html;
              }}
            />
            <p class="editor-footnote">
              选中文字可设置格式；行距与段前、段后间距作用于当前或选中的段落。支持 Ctrl / ⌘ + Z
              撤销、Ctrl / ⌘ + Shift + Z 重做。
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
