import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';
import { useEditorDraftStore } from '../../store/editor.store';
import { usePreviewSessionStore } from '../../store/preview-session.store';
import { useTemplateLibrary } from './templates-library.store';

export function useTemplatesPage() {
	const router = useRouter();
	const draft = useEditorDraftStore();
	draft.ensureWorkingDraft();
	const session = usePreviewSessionStore();
	const library = useTemplateLibrary();
	const link = ref('');
	const error = ref('');
	const editorLink = computed(() => {
		return {
			path: '/editor',
			query: {
				kind: 'template',
				...(draft.template.document ? { id: draft.template.document.id } : {}),
			},
		};
	});
	async function create() {
		if (!library.locked.value) {
			await router.push({ path: '/editor', query: { kind: 'template', new: 'true' } });
		}
	}
	async function open() {
		if (library.locked.value) {
			return;
		}
		error.value = '';
		try {
			const url = new URL(link.value.trim(), window.location.origin);
			const id = url.searchParams.get('id');
			if (
				url.origin !== window.location.origin ||
				url.pathname !== '/editor' ||
				url.searchParams.get('kind') !== 'template' ||
				url.searchParams.getAll('id').length !== 1 ||
				!id ||
				url.searchParams.has('draftId') ||
				url.searchParams.has('new')
			) {
				throw new Error();
			}
			await router.push({ path: '/editor', query: { kind: 'template', id } });
		} catch {
			error.value = '请粘贴本站已保存模板的编辑链接。';
		}
	}
	return {
		library,
		draft,
		session,
		link,
		error,
		create,
		open,
		editorLink,
	};
}
