import {
	computed,
	ref,
	onBeforeUnmount,
	watch,
} from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { ArticleList, ArticleMetadata } from '../../../../backend/app/lib/article-document';
import {
	listArticles,
	readArticle,
	renameArticle,
	ArticleRequestError,
	duplicateArticle,
	changeArticleDeletion,
} from '../../request/article';
import { useEditorDraftStore } from '../../store/editor.store';
import { useArticleListPreview } from './articles-preview.store';
import { exportSavedArticle } from '../../request/archive';
import { downloadArchive } from '../../component/editor/archive-download';
import { downloadBodyBackup } from '../../component/editor/editor-backup';
import { useArchiveImport } from './articles-import.store';
import { articleMetadata } from '../../../../backend/app/lib/article-fields';

type ArticleAction = { kind: 'new' } | { kind: 'open'; article: ArticleMetadata };

export function useArticlesPage() {
	const router = useRouter();
	const route = useRoute();
	const deletedMode = computed(() => {
		return route.query.deleted === 'true';
	});
	const draft = useEditorDraftStore();
	draft.ensureWorkingDraft();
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
	const deleteTarget = ref<ArticleMetadata | null>(null);
	const deleteError = ref('');
	const mutating = ref('');
	const pendingAction = ref<ArticleAction | null>(null);
	const exporting = ref('');
	const exportFallback = ref<ArticleMetadata | null>(null);
	let exportController: AbortController | undefined;
	let disposed = false;
	let epoch = 0;
	let listController: AbortController | undefined;
	let openController: AbortController | undefined;
	const busy = computed(() => {
		return (
			draft.writing() ||
			renaming.value ||
			Boolean(opening.value) ||
			Boolean(mutating.value) ||
			importer.busy.value
		);
	});
	const importer = useArchiveImport(async (document) => {
		if (disposed) {
			return;
		}
		if (deletedMode.value) {
			await router.replace({ path: '/articles' });
		}
		await refresh();
		if (!disposed) {
			await preview.select(articleMetadata(document));
		}
	});
	async function exportArticle(article: ArticleMetadata) {
		if (exporting.value) {
			return;
		}
		exportController = new AbortController();
		const signal = exportController.signal;
		exporting.value = article.id;
		actionError.value = '';
		message.value = '';
		exportFallback.value = null;
		try {
			const archive = await exportSavedArticle(
				article.id,
				Boolean(article.deletedAt),
				signal,
			);
			if (!disposed && !signal.aborted) {
				downloadArchive(archive);
				message.value = `已发起服务器保存版本的文档包下载：${archive.images} 个本地图片已包含；${archive.externalImages} 个外链仅保留 URL，显示依赖原站。`;
			}
		} catch (error) {
			if (!disposed && !signal.aborted) {
				actionError.value =
					error instanceof Error ? error.message : '文档包导出失败，请重试。';
				exportFallback.value = article;
			}
		} finally {
			exporting.value = '';
		}
	}
	async function backupSavedBody() {
		const target = exportFallback.value;
		if (!target || exporting.value) {
			return;
		}
		exportController = new AbortController();
		const signal = exportController.signal;
		exporting.value = target.id;
		try {
			const document = await readArticle(target.id, signal, Boolean(target.deletedAt));
			if (!disposed && !signal.aborted) {
				downloadBodyBackup(document.name, document.content);
				message.value =
					'已发起正文 HTML 下载；不包含本地图片文件，图片仍依赖原服务器或原站。';
			}
		} catch (error) {
			if (!disposed && !signal.aborted) {
				actionError.value =
					error instanceof Error ? error.message : '正文备份读取失败，请重试。';
			}
		} finally {
			exporting.value = '';
		}
	}
	async function refresh() {
		if (renaming.value || opening.value || mutating.value) {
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
			const result = await listArticles(listController.signal, deletedMode.value);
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
		if (busy.value || pendingAction.value || deleteTarget.value || deletedMode.value) {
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
			if (
				error instanceof ArticleRequestError &&
				['ARTICLE_CONFLICT', 'ARTICLE_DELETED', 'ARTICLE_NOT_FOUND'].includes(error.code)
			) {
				draft.protectArticle(target.id, error.message);
			}
			if (!disposed) {
				renameError.value =
					(error instanceof Error ? error.message : '重命名失败，请重试。') +
					(error instanceof ArticleRequestError &&
						['ARTICLE_CONFLICT', 'ARTICLE_NOT_FOUND', 'ARTICLE_DELETED'].includes(
							error.code,
						)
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
			!draft.workingDraft.active &&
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
		if (
			busy.value ||
			pendingAction.value ||
			deleteTarget.value ||
			(action.kind === 'open' && deletedMode.value)
		) {
			return;
		}
		cancelRename();
		const keepsDraft =
			action.kind === 'open' &&
			!draft.workingDraft.active &&
			draft.article.document?.id === action.article.id &&
			draft.article.document.revision === action.article.revision;
		if (!keepsDraft && draft.hasUnsavedEditing()) {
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
	async function switchMode(deleted: boolean) {
		if (
			busy.value ||
			pendingAction.value ||
			deleteTarget.value ||
			deleted === deletedMode.value
		) {
			return;
		}
		await router.replace({ path: '/articles', query: deleted ? { deleted: 'true' } : {} });
	}
	function requestDelete(article: ArticleMetadata) {
		if (busy.value || pendingAction.value || deleteTarget.value || deletedMode.value) {
			return;
		}
		cancelRename();
		deleteTarget.value = article;
		deleteError.value = '';
		message.value = '';
		actionError.value = '';
	}
	function cancelDelete() {
		if (!mutating.value) {
			deleteTarget.value = null;
			deleteError.value = '';
		}
	}
	async function deleteArticle() {
		const target = deleteTarget.value;
		if (!target || busy.value) {
			return;
		}
		mutating.value = target.id;
		deleteError.value = '';
		let succeeded = false;
		try {
			const deleted = await changeArticleDeletion(target, true);
			draft.markArticleDeleted(deleted.id);
			if (!disposed) {
				if (preview.selected.value?.id === target.id) {
					preview.close();
				}
				deleteTarget.value = null;
				message.value = `“${deleted.name}”已删除，可在“已删除”中恢复。`;
				succeeded = true;
			}
		} catch (error) {
			if (
				error instanceof ArticleRequestError &&
				['ARTICLE_CONFLICT', 'ARTICLE_DELETED', 'ARTICLE_NOT_FOUND'].includes(error.code)
			) {
				draft.protectArticle(target.id, error.message);
			}
			if (!disposed) {
				deleteError.value =
					(error instanceof Error ? error.message : '删除失败，请重试。') +
					' 当前内容已保留；可取消并刷新列表核对。';
			}
		} finally {
			mutating.value = '';
		}
		if (succeeded) {
			await refresh();
		}
	}
	async function mutate(article: ArticleMetadata, restore: boolean) {
		if (
			busy.value ||
			pendingAction.value ||
			deleteTarget.value ||
			restore !== deletedMode.value
		) {
			return;
		}
		cancelRename();
		mutating.value = article.id;
		actionError.value = '';
		message.value = '';
		let succeeded = false;
		try {
			const result = restore
				? await changeArticleDeletion(article, false)
				: await duplicateArticle(article);
			if (!disposed) {
				message.value = restore
					? `“${result.name}”已恢复，请重新打开以继续编辑。`
					: `已创建“${result.name}”，当前编辑内容保持。`;
				succeeded = true;
			}
		} catch (error) {
			if (
				error instanceof ArticleRequestError &&
				['ARTICLE_CONFLICT', 'ARTICLE_DELETED', 'ARTICLE_NOT_FOUND'].includes(error.code)
			) {
				draft.protectArticle(article.id, error.message);
			}
			if (!disposed) {
				actionError.value =
					(error instanceof Error ? error.message : '操作失败，请重试。') +
					' 当前编辑内容已保留，可刷新列表核对。';
			}
		} finally {
			mutating.value = '';
		}
		if (succeeded) {
			if (restore && deletedMode.value) {
				await switchMode(false);
			} else {
				await refresh();
			}
		}
	}
	onBeforeUnmount(() => {
		disposed = true;
		exportController?.abort();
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
	watch(
		deletedMode,
		() => {
			listController?.abort();
			exportController?.abort();
			exportFallback.value = null;
			actionError.value = '';
			message.value = '';
			epoch++;
			preview.close();
			data.value = { articles: [], issues: [] };
			void refresh();
		},
		{ immediate: true },
	);
	return {
		importer,
		exporting,
		exportArticle,
		exportFallback,
		backupSavedBody,
		preview,
		deletedMode,
		switchMode,
		deleteTarget,
		deleteError,
		mutating,
		requestDelete,
		cancelDelete,
		deleteArticle,
		mutate,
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
