import { defineComponent, onBeforeUnmount, onMounted, ref } from 'vue';
import TinyEditor from '@tinymce/tinymce-vue';
import type { Editor } from 'tinymce';
import UiNotice from '../ui/notice';
import { createEditorOptions, editorAssetRoot } from './editor-options';

export default defineComponent({
  name: 'RichTextEditor',
  props: { modelValue: { type: String, default: '' }, readonly: Boolean },
  emits: {
    'update:modelValue': (_html: string) => true,
    ready: (_editor: Editor) => true,
    error: (_message: string) => true,
  },
  setup(props, { emit }) {
    const preservePasteBackground = ref(false);
    const recognizeWechatTitle = ref(true);
    const init = createEditorOptions(
      () => preservePasteBackground.value,
      () => recognizeWechatTitle.value,
    );
    const loading = ref(true);
    const error = ref('');
    let timeout: ReturnType<typeof setTimeout> | undefined;
    let alive = true;
    onMounted(() => {
      if (!loading.value) return;
      timeout = setTimeout(() => {
        error.value = '编辑器加载失败，请刷新页面重试。';
        loading.value = false;
        emit('error', error.value);
      }, 12000);
    });
    onBeforeUnmount(() => {
      alive = false;
      clearTimeout(timeout);
    });
    function ready(_event: unknown, editor: Editor) {
      if (!alive) {
        editor.remove();
        return;
      }
      clearTimeout(timeout);
      loading.value = false;
      error.value = '';
      const html = editor.getContent();
      if (html !== props.modelValue) emit('update:modelValue', html);
      emit('ready', editor);
    }
    return () => (
      <section class="rich-editor-shell" aria-label="正文编辑区" aria-busy={loading.value}>
        {loading.value && (
          <p class="editor-loading" role="status">
            正在准备编辑器…
          </p>
        )}
        {error.value && <UiNotice tone="error" message={error.value} />}
        <div class="editor-paste-controls">
          <label class="editor-paste-options">
            <input
              type="checkbox"
              checked={preservePasteBackground.value}
              disabled={props.readonly}
              onChange={(event) => {
                if (event.target instanceof HTMLInputElement)
                  preservePasteBackground.value = event.target.checked;
              }}
            />
            粘贴时保留背景色
          </label>
          <label
            class="editor-paste-options"
            title="缺少原标题标签时，将 24px、居中、2px 字间距和正常字重的文字片段识别为一级标题。"
          >
            <input
              type="checkbox"
              aria-label="识别公众号一级标题"
              checked={recognizeWechatTitle.value}
              disabled={props.readonly}
              onChange={(event) => {
                if (event.target instanceof HTMLInputElement)
                  recognizeWechatTitle.value = event.target.checked;
              }}
            />
            识别公众号一级标题
          </label>
        </div>
        <TinyEditor
          init={init}
          licenseKey="gpl"
          tinymceScriptSrc={`${editorAssetRoot}/tinymce.min.js`}
          modelValue={props.modelValue}
          readonly={props.readonly}
          modelEvents="input change undo redo compositionend setcontent"
          {...{
            onInit: ready,
            'onUpdate:modelValue': (html: string) => emit('update:modelValue', html),
          }}
        />
      </section>
    );
  },
});
