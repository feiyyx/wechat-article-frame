import { computed } from 'vue';
import { useRoute } from 'vue-router';
import { useEditorDraftStore } from '../../store/editor.store';

export function usePreviewPage() {
  const route = useRoute();
  const draft = useEditorDraftStore();
  const kind = computed(() => (route.query.kind === 'template' ? 'template' : 'article'));
  const title = computed(() => (kind.value === 'template' ? '模板预览' : '文章预览'));
  const html = computed(() => draft.drafts[kind.value]);
  const previewTitle = computed(
    () =>
      draft.$state.titles?.[kind.value]?.trim() ||
      (kind.value === 'template' ? '模板标题' : '文章标题'),
  );
  const kindLink = (value: 'article' | 'template') => ({
    path: '/preview',
    query: { kind: value },
  });
  const editorLink = computed(() => ({ path: '/editor', query: { kind: kind.value } }));
  return { kind, title, html, previewTitle, kindLink, editorLink };
}
