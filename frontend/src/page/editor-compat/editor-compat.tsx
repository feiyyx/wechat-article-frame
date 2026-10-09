import { defineComponent } from 'vue';
import RichTextEditor from '../../component/editor/rich-text-editor';
import UiButton from '../../component/ui/button';
import UiNotice from '../../component/ui/notice';
import { useEditorCompatibility } from './editor-compat.store';
import '../editor/editor.scss';
import './editor-compat.scss';

export default defineComponent({
  name: 'EditorCompatibilityPage',
  setup() {
    const page = useEditorCompatibility();
    return () => (
      <div class="editor-page">
        <h1>编辑器兼容性验证</h1>
        <UiNotice message="此页面用于检查编辑器集成与样例；HTML 暂存和复制仅为验证工具。" />
        <div class="compat-controls">
          <label>
            HTML 样例{' '}
            <select aria-label="HTML 样例" onChange={page.loadSample}>
              {page.editorSamples.map((sample) => (
                <option key={sample.key} value={sample.key}>
                  {sample.label}
                </option>
              ))}
            </select>
          </label>
          <UiButton disabled={!page.editor.value} onClick={page.capture}>
            读取 HTML
          </UiButton>
          <UiButton disabled={!page.serialized.value || page.readonly.value} onClick={page.reload}>
            重新载入
          </UiButton>
          <UiButton disabled={!page.editor.value} onClick={() => void page.copy()}>
            复制验证内容
          </UiButton>
          <label>
            <input
              type="checkbox"
              checked={page.readonly.value}
              onChange={(event) => {
                if (event.target instanceof HTMLInputElement)
                  page.readonly.value = event.target.checked;
              }}
            />
            只读模式
          </label>
        </div>
        {page.message.value && (
          <UiNotice tone={page.failed.value ? 'error' : 'success'} message={page.message.value} />
        )}
        <RichTextEditor
          modelValue={page.html.value}
          readonly={page.readonly.value}
          onUpdate:modelValue={(html: string) => {
            page.html.value = html;
          }}
          onReady={page.bindEditor}
        />
        <label class="compat-output-label">
          原始剪贴板 HTML（粘贴前）
          <textarea aria-label="原始剪贴板 HTML" readonly value={page.clipboardHtml.value} />
        </label>
        {page.clipboardReceived.value && (
          <p class="editor-footnote">
            剪贴板格式：{page.clipboardTypes.value.join('、') || '无可读取格式'}。
            {page.clipboardHtml.value
              ? '可与下方的编辑器 HTML 快照对比，检查标题标签是否由浏览器提供。'
              : '本次没有可读取的 HTML。'}
          </p>
        )}
        <label class="compat-output-label">
          当前 HTML 快照
          <textarea aria-label="当前 HTML 快照" readonly value={page.serialized.value} />
        </label>
      </div>
    );
  },
});
