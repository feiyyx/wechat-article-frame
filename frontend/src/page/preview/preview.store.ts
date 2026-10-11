import { computed } from 'vue';
import { useRoute } from 'vue-router';
import { useEditorDraftStore } from '../../store/editor.store';

export function usePreviewPage() {
	const route = useRoute();
	const draft = useEditorDraftStore();
	const kind = computed(() => {
		return route.query.kind === 'template' ? 'template' : 'article';
	});
	const title = computed(() => {
		return kind.value === 'template' ? '模板预览' : '文章预览';
	});
	const html = computed(() => {
		return draft.drafts[kind.value];
	});
	const previewTitle = computed(() => {
		return (
			(kind.value === 'article' ? draft.article.metadata.title.trim() : '') ||
			draft.$state.titles?.[kind.value]?.trim() ||
			(kind.value === 'template' ? '模板标题' : '文章标题')
		);
	});
	const kindLink = (value: 'article' | 'template') => {
		return {
			path: '/preview',
			query: { kind: value },
		};
	};
	const editorLink = computed(() => {
		return {
			path: '/editor',
			query: {
				kind: kind.value,
				...(kind.value === 'article' && draft.article.document
					? { id: draft.article.document.id }
					: {}),
			},
		};
	});
	return {
		draft,
		kind,
		title,
		html,
		previewTitle,
		kindLink,
		editorLink,
	};
}
