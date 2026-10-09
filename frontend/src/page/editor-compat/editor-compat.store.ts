import { onBeforeUnmount, ref, shallowRef } from 'vue';
import type { Editor } from 'tinymce';
import { editorSamples } from './samples';

export function useEditorCompatibility() {
  const html = ref<string>(editorSamples[0].html);
  const serialized = ref('');
  const readonly = ref(false);
  const editor = shallowRef<Editor>();
  const message = ref('');
  const failed = ref(false);
  const clipboardHtml = ref('');
  const clipboardTypes = ref<string[]>([]);
  const clipboardReceived = ref(false);
  function receivePaste(event: ClipboardEvent) {
    clipboardReceived.value = true;
    clipboardHtml.value = event.clipboardData?.getData('text/html') ?? '';
    clipboardTypes.value = Array.from(event.clipboardData?.types ?? []);
  }
  function bindEditor(instance: Editor) {
    editor.value?.off('paste', receivePaste);
    editor.value = instance;
    // Capture the browser payload before TinyMCE's paste filtering; do not alter the event.
    instance.on('paste', receivePaste, true);
  }
  function loadSample(event: Event) {
    const select = event.target;
    if (select instanceof HTMLSelectElement) {
      const sample = editorSamples.find((item) => item.key === select.value);
      if (sample) {
        html.value = sample.html;
        serialized.value = '';
        message.value = '';
      }
    }
  }
  function capture() {
    serialized.value = editor.value?.getContent() ?? '';
    message.value = '已读取当前编辑器 HTML。';
    failed.value = false;
  }
  function reload() {
    editor.value?.setContent(serialized.value);
    html.value = editor.value?.getContent() ?? '';
    message.value = '已重新载入，可继续编辑。';
    failed.value = false;
  }
  async function copy() {
    try {
      if (!editor.value || !navigator.clipboard?.write || typeof ClipboardItem === 'undefined')
        throw new Error('unsupported');
      await navigator.clipboard.write([
        new ClipboardItem({
          'text/html': new Blob([editor.value.getContent()], { type: 'text/html' }),
          'text/plain': new Blob([editor.value.getContent({ format: 'text' })], {
            type: 'text/plain',
          }),
        }),
      ]);
      message.value = '验证内容已复制，可在接收富文本的编辑区粘贴。';
      failed.value = false;
    } catch {
      message.value = '复制验证失败，请使用支持剪贴板的浏览器与本机地址。';
      failed.value = true;
    }
  }
  onBeforeUnmount(() => {
    editor.value?.off('paste', receivePaste);
    editor.value = undefined;
  });
  return {
    html,
    serialized,
    readonly,
    editor,
    editorSamples,
    message,
    failed,
    clipboardHtml,
    clipboardTypes,
    clipboardReceived,
    bindEditor,
    loadSample,
    capture,
    reload,
    copy,
  };
}
