import { computed, ref } from 'vue';
import { useRoute } from 'vue-router';
import { useEditorDraftStore } from '../../store/editor.store';

export function useEditorPage() {
	const route = useRoute();
	const draft = useEditorDraftStore();
	const previewOpen = ref(false);
	const kind = computed(() => {
		return route.query.kind === 'template' ? 'template' : 'article';
	});
	const title = computed(() => {
		return kind.value === 'template' ? '编辑模板' : '写文章';
	});
	const html = computed({
		get: () => {
			return draft.drafts[kind.value];
		},
		set: (value: string) => {
			return draft.update(kind.value, value);
		},
	});
	const documentTitle = computed({
		// Existing development sessions may predate the title field; retain their body drafts.
		get: () => {
			return draft.$state.titles?.[kind.value] ?? '';
		},
		set: (value: string) => {
			draft.$patch((state) => {
				state.titles ??= { article: '', template: '' };
				state.titles[kind.value] = value;
			});
		},
	});
	const previewTitle = computed(() => {
		return documentTitle.value.trim() || (kind.value === 'template' ? '模板标题' : '文章标题');
	});
	function updateTitle(event: Event) {
		if (event.target instanceof HTMLInputElement) {
			documentTitle.value = event.target.value;
		}
	}
	const kindLink = (value: 'article' | 'template') => {
		return {
			path: '/editor',
			query: { kind: value },
		};
	};
	return {
		title,
		html,
		kind,
		kindLink,
		previewOpen,
		documentTitle,
		previewTitle,
		updateTitle,
	};
}
