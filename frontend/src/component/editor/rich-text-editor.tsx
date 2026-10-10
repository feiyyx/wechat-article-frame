import { defineComponent } from 'vue';
import TinyEditor from '@tinymce/tinymce-vue';
import type { Editor } from 'tinymce';
import UiNotice from '../ui/notice';
import { editorAssetRoot } from './editor-options';
import { useRichTextEditor } from './rich-text-editor.store';

export default defineComponent({
  name: 'RichTextEditor',
  props: { modelValue: { type: String, default: '' }, readonly: Boolean },
  emits: {
    'update:modelValue': (_html: string) => true,
    ready: (_editor: Editor) => true,
    error: (_message: string) => true,
  },
  setup(props, { emit }) {
    const state = useRichTextEditor(
      () => props.modelValue,
      (html) => emit('update:modelValue', html),
      (editor) => emit('ready', editor),
      (message) => emit('error', message),
    );
    return () => (
      <section class="rich-editor-shell" aria-label="正文编辑区" aria-busy={state.loading.value}>
        {state.loading.value && (
          <p class="editor-loading" role="status">
            正在准备编辑器…
          </p>
        )}
        {state.error.value && <UiNotice tone="error" message={state.error.value} />}
        <div class="editor-paste-controls">
          <label class="editor-paste-options">
            <input
              type="checkbox"
              checked={state.preservePasteBackground.value}
              disabled={props.readonly}
              onChange={state.updateBackground}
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
              checked={state.recognizeWechatTitle.value}
              disabled={props.readonly}
              onChange={state.updateHeadingRecognition}
            />
            识别公众号一级标题
          </label>
        </div>
        <TinyEditor
          init={state.init}
          licenseKey="gpl"
          tinymceScriptSrc={`${editorAssetRoot}/tinymce.min.js`}
          modelValue={props.modelValue}
          readonly={props.readonly}
          modelEvents="input change undo redo compositionend setcontent"
          {...{
            onInit: state.ready,
            'onUpdate:modelValue': (html: string) => emit('update:modelValue', html),
          }}
        />
      </section>
    );
  },
});
