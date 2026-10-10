import { onBeforeUnmount, onMounted, ref } from 'vue';
import type { Editor } from 'tinymce';
import { createEditorOptions } from './editor-options';

export function useRichTextEditor(
  currentHtml: () => string,
  publish: (html: string) => void,
  reportReady: (editor: Editor) => void,
  reportError: (message: string) => void,
) {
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
      reportError(error.value);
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
    if (html !== currentHtml()) publish(html);
    reportReady(editor);
  }
  function updateBackground(event: Event) {
    if (event.target instanceof HTMLInputElement)
      preservePasteBackground.value = event.target.checked;
  }
  function updateHeadingRecognition(event: Event) {
    if (event.target instanceof HTMLInputElement) recognizeWechatTitle.value = event.target.checked;
  }
  return {
    init,
    loading,
    error,
    preservePasteBackground,
    recognizeWechatTitle,
    ready,
    updateBackground,
    updateHeadingRecognition,
  };
}
