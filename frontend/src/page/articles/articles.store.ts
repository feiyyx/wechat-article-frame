import {
	computed,
	ref,
	onBeforeUnmount,
	watch,
} from 'vue';
import { useRouter } from 'vue-router';
import type { ArticleList, ArticleMetadata } from '../../../../backend/app/lib/article-document';
import {
	listArticles,
	readArticle,
	renameArticle,
	ArticleRequestError,
} from '../../request/article';
import { useEditorDraftStore } from '../../store/editor.store';
import { useArticleListPreview } from './articles-preview.store';

type ArticleAction = { kind: 'new' } | { kind: 'open'; article: ArticleMetadata };

export function useArticlesPage() {
	const router = useRouter();
	const draft = useEditorDraftStore();
	const preview = useArticleListPreview();
	const data = ref<ArticleList>({ articles: [], issues: [] });
	const loading = ref(false);
	const loadError = ref('');
	const actionError = ref('');
	const message = ref('');
	const opening = ref('');
	const renaming = ref(false);
	const renameTarget = ref<ArticleMetadata | null>(null);
	const renameName = ref('');
	const renameError = ref('');
	const pendingAction = ref<ArticleAction | null>(null);
	let disposed = false;
	let epoch = 0;
	let listController: AbortController | undefined;
	let openController: AbortController | undefined;
	const busy = computed(() => {
		return draft.article.saving || renaming.value || Boolean(opening.value);
	});
	async function refresh() {
		if (renaming.value || opening.value) {
			return;
		}
		listController?.abort();
		listController = new AbortController();
		const current = ++epoch;
		loading.value = true;
		loadError.value = '';
		renameTarget.value = null;
		renameError.value = '';
		try {
			const result = await listArticles(listController.signal);
			if (!disposed && current === epoch) {
				data.value = result;
				preview.synchronize(result.articles);
			}
		} catch (error) {
			if (!disposed && current === epoch) {
				loadError.value =
					error instanceof Error ? error.message : '文章列表无法读取，请重试。';
			}
		} finally {
			if (current === epoch) {
				loading.value = false;
			}
		}
	}
	function startRename(article: ArticleMetadata) {
		if (busy.value || pendingAction.value) {
			return;
		}
		renameTarget.value = article;
		renameName.value = article.name;
		renameError.value = '';
		message.value = '';
		actionError.value = '';
	}
	function cancelRename() {
		if (!renaming.value) {
			renameTarget.value = null;
			renameError.value = '';
		}
	}
	async function rename() {
		const target = renameTarget.value;
		if (!target || busy.value) {
			return;
		}
		renaming.value = true;
		renameError.value = '';
		let succeeded = false;
		try {
			const renamed = await renameArticle(target, renameName.value);
			draft.acceptRename(renamed, target.revision);
			if (!disposed) {
				message.value = `“${renamed.name}”已重命名。`;
				succeeded = true;
			}
		} catch (error) {
			if (!disposed) {
				renameError.value =
					(error instanceof Error ? error.message : '重命名失败，请重试。') +
					(error instanceof ArticleRequestError &&
						['ARTICLE_CONFLICT', 'ARTICLE_NOT_FOUND'].includes(error.code)
						? ' 请取消并刷新列表后重试。'
						: '');
			}
		} finally {
			renaming.value = false;
		}
		if (succeeded) {
			await refresh();
		}
	}
	async function perform(action: ArticleAction) {
		actionError.value = '';
		message.value = '';
		if (action.kind === 'new') {
			draft.newArticle();
			await router.push({ path: '/editor', query: { kind: 'article' } });
			return;
		}
		const article = action.article;
		// Returning to the same revision keeps the current unsaved draft.
		if (
			draft.article.document?.id === article.id &&
			draft.article.document.revision === article.revision &&
			draft.hasUnsavedArticle()
		) {
			await router.push({ path: '/editor', query: { kind: 'article', id: article.id } });
			return;
		}
		opening.value = article.id;
		openController = new AbortController();
		try {
			const document = await readArticle(article.id, openController.signal);
			if (!disposed) {
				draft.openArticle(document);
				await router.push({ path: '/editor', query: { kind: 'article', id: document.id } });
			}
		} catch (error) {
			if (!disposed) {
				actionError.value =
					(error instanceof Error ? error.message : '文章无法打开。') +
					' 当前草稿已保留，可刷新列表后重试。';
			}
		} finally {
			opening.value = '';
		}
	}
	async function requestAction(action: ArticleAction) {
		if (busy.value || pendingAction.value) {
			return;
		}
		cancelRename();
		const keepsDraft =
			action.kind === 'open' &&
			draft.article.document?.id === action.article.id &&
			draft.article.document.revision === action.article.revision;
		if (!keepsDraft && draft.hasUnsavedArticle()) {
			pendingAction.value = action;
			return;
		}
		await perform(action);
	}
	async function confirmAction() {
		const action = pendingAction.value;
		if (!action || busy.value) {
			return;
		}
		pendingAction.value = null;
		await perform(action);
	}
	onBeforeUnmount(() => {
		disposed = true;
		epoch++;
		listController?.abort();
		openController?.abort();
	});
	watch(
		() => {
			return draft.article.saving;
		},
		(saving, wasSaving) => {
			if (wasSaving && !saving && !disposed) {
				void refresh();
			}
		},
	);
	void refresh();
	return {
		preview,
		data,
		loading,
		loadError,
		actionError,
		message,
		opening,
		renaming,
		renameTarget,
		renameName,
		renameError,
		pendingAction,
		busy,
		refresh,
		startRename,
		cancelRename,
		rename,
		requestAction,
		confirmAction,
	};
}

export function articleTime(value: string) {
	return new Intl.DateTimeFormat('zh-CN', {
		year: 'numeric',
		month: '2-digit',
		day: '2-digit',
		hour: '2-digit',
		minute: '2-digit',
	}).format(new Date(value));
}
