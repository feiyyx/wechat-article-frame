import {
	computed,
	shallowRef,
	ref,
	watch,
	onBeforeUnmount,
} from 'vue';
import { useRoute } from 'vue-router';
import { useEditorDraftStore } from '../../store/editor.store';
import { usePreviewSessionStore } from '../../store/preview-session.store';
import { readArticle, ArticleRequestError } from '../../request/article';
import {
	documentPreviewSnapshot,
	type DocumentPreviewSnapshot,
	type PreviewKind,
} from '../../component/preview/document-snapshot';

export function usePreviewPage() {
	const route = useRoute();
	const draft = useEditorDraftStore();
	const session = usePreviewSessionStore();
	const saved = shallowRef<DocumentPreviewSnapshot | null>(null);
	const loading = ref(false);
	const error = ref('');
	const errorCode = ref('');
	let controller: AbortController | undefined;
	let epoch = 0;
	let disposed = false;
	const savedMode = computed(() => {
		return route.name === 'article-preview';
	});
	const kind = computed(() => {
		return !savedMode.value && route.query.kind === 'template' ? 'template' : 'article';
	});
	const title = computed(() => {
		return savedMode.value
			? '已保存文章预览'
			: kind.value === 'template'
				? '模板预览'
				: '文章预览';
	});
	const snapshot = computed(() => {
		if (savedMode.value) {
			return saved.value;
		}
		if (!session.available[kind.value]) {
			return null;
		}
		return documentPreviewSnapshot(
			{
				type: kind.value,
				name: draft.$state.titles?.[kind.value] ?? '',
				content: draft.drafts[kind.value],
				...draft[kind.value].metadata,
			},
			'session',
		);
	});
	async function load() {
		controller?.abort();
		const current = ++epoch;
		saved.value = null;
		error.value = '';
		errorCode.value = '';
		loading.value = false;
		if (!savedMode.value) {
			return;
		}
		const id = route.params.id;
		if (typeof id !== 'string' || !id) {
			error.value = '文章链接中的 ID 不正确，请检查链接或返回文章列表。';
			errorCode.value = 'INVALID_ID';
			return;
		}
		controller = new AbortController();
		loading.value = true;
		try {
			const document = await readArticle(id, controller.signal);
			if (!disposed && current === epoch) {
				saved.value = documentPreviewSnapshot(document, 'saved');
			}
		} catch (cause) {
			if (!disposed && current === epoch) {
				error.value = cause instanceof Error ? cause.message : '文章无法读取，请重试。';
				errorCode.value = cause instanceof ArticleRequestError ? cause.code : '';
			}
		} finally {
			if (current === epoch) {
				loading.value = false;
			}
		}
	}
	watch(
		() => {
			return [savedMode.value, route.params.id];
		},
		() => {
			void load();
		},
		{ immediate: true },
	);
	onBeforeUnmount(() => {
		disposed = true;
		epoch++;
		controller?.abort();
	});
	const kindLink = (value: PreviewKind) => {
		return { path: '/preview', query: { kind: value } };
	};
	const editorLink = computed(() => {
		// A saved preview can read another article without changing the active editor target.
		const targetKind = savedMode.value ? session.lastKind : kind.value;
		if (!targetKind) {
			return saved.value
				? { path: '/editor', query: { kind: 'article', id: String(route.params.id) } }
				: null;
		}
		const working = draft.workingDraft;
		return {
			path: '/editor',
			query: {
				kind: targetKind,
				...(targetKind === 'article'
					? working.active && working.document
						? { draftId: working.document.id }
						: draft.article.document
							? { id: draft.article.document.id }
							: {}
					: draft.template.document
						? { id: draft.template.document.id }
						: {}),
			},
		};
	});
	const sourceNotice = computed(() => {
		if (!savedMode.value) {
			return '只读预览当前会话的草稿，包含尚未保存的修改；返回编辑可继续写作。';
		}
		const savedAt = saved.value?.savedAt;
		return `只读预览服务器最近保存的文章，不包含尚未保存的修改。${savedAt ? `保存时间：${new Date(savedAt).toLocaleString('zh-CN')}。` : ''}`;
	});
	return {
		savedMode,
		kind,
		title,
		snapshot,
		loading,
		error,
		errorCode,
		retry: load,
		kindLink,
		editorLink,
		editorLabel: computed(() => {
			return savedMode.value && !session.lastKind ? '编辑这篇文章 →' : '返回编辑 →';
		}),
		sourceNotice,
	};
}
