import {
	computed,
	ref,
	watch,
	onBeforeUnmount,
} from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type {
	DraftList,
	DraftMetadata,
	DraftDocument,
} from '../../../../backend/app/lib/draft-document';
import type { ArticleMetadata } from '../../../../backend/app/lib/article-document';
import { draftMetadata } from '../../../../backend/app/lib/draft-fields';
import { listDrafts, readDraft, changeDraftDeletion } from '../../request/draft';
import { listArticles } from '../../request/article';
import { DocumentRequestError } from '../../request/document';
import { useEditorDraftStore } from '../../store/editor.store';
import { useDocumentListPreview } from '../../component/preview/document-list-preview.store';

type DraftAction = { kind: 'new' } | { kind: 'open' | 'copy'; document: DraftMetadata };

export function draftTime(value: string) {
	return new Intl.DateTimeFormat('zh-CN', {
		year: 'numeric',
		month: '2-digit',
		day: '2-digit',
		hour: '2-digit',
		minute: '2-digit',
		second: '2-digit',
	}).format(new Date(value));
}
export function draftName(document: DraftMetadata) {
	return (
		document.name || `未命名草稿 · ${draftTime(document.createdAt)} · ${document.id.slice(-4)}`
	);
}

export function useDraftsPage() {
	const route = useRoute();
	const router = useRouter();
	const editor = useEditorDraftStore();
	editor.ensureWorkingDraft();
	const deletedMode = computed(() => {
		return route.query.deleted === 'true';
	});
	const preview = useDocumentListPreview<DraftDocument, DraftMetadata>({
		read: readDraft,
		metadata: draftMetadata,
		label: '草稿',
	});
	const data = ref<DraftList>({ drafts: [], issues: [] });
	const loading = ref(false);
	const loadError = ref('');
	const actionError = ref('');
	const message = ref('');
	const opening = ref('');
	const mutating = ref('');
	const pendingAction = ref<DraftAction | null>(null);
	const deleteTarget = ref<DraftMetadata | null>(null);
	const deleteError = ref('');
	const sources = ref<Record<string, ArticleMetadata>>({});
	const sourcesComplete = ref(false);
	const sourceIssues = ref<string[]>([]);
	let pauseToken: ReturnType<typeof editor.pauseWorkingDraft> = null;
	let disposed = false;
	let epoch = 0;
	let listController: AbortController | undefined;
	let sourceController: AbortController | undefined;
	let openController: AbortController | undefined;
	const busy = computed(() => {
		return editor.writing() || Boolean(opening.value || mutating.value);
	});
	const rows = computed(() => {
		const seen = new Set<string>();
		return [...data.value.drafts]
			.sort((a, b) => {
				return (
					(b.deletedAt || b.updatedAt).localeCompare(a.deletedAt || a.updatedAt) ||
					a.id.localeCompare(b.id)
				);
			})
			.map((document) => {
				const retained =
					!deletedMode.value &&
					document.sourceArticleId !== null &&
					seen.has(document.sourceArticleId);
				if (document.sourceArticleId !== null) {
					seen.add(document.sourceArticleId);
				}
				return { document, retained };
			});
	});
	function sourceDescription(document: DraftMetadata) {
		if (!document.sourceArticleId) {
			return '独立草稿 · 保存文章时将创建新文章';
		}
		const source = sources.value[document.sourceArticleId];
		const revision = `基于文章修订 ${document.sourceArticleRevision}`;
		if (source) {
			return `来源：${source.name} · ${revision}${source.deletedAt ? ' · 来源已删除，可另存文章' : source.revision !== document.sourceArticleRevision ? ' · 文章已有新版本' : ''}`;
		}
		return `${sourcesComplete.value && !sourceIssues.value.includes(document.sourceArticleId) ? '来源文章不存在，草稿仍可独立继续' : '来源文章暂无法确认'} · ${revision}`;
	}
	async function loadSources(current: number) {
		sourceController?.abort();
		sourceController = new AbortController();
		const result = await Promise.allSettled([
			listArticles(sourceController.signal),
			listArticles(sourceController.signal, true),
		]);
		if (disposed || current !== epoch) {
			return;
		}
		const items: ArticleMetadata[] = [];
		const issues: string[] = [];
		for (const response of result) {
			if (response.status === 'fulfilled') {
				items.push(...response.value.articles);
				issues.push(
					...response.value.issues.map((issue) => {
						return issue.id;
					}),
				);
			}
		}
		sources.value = Object.fromEntries(
			items.map((item) => {
				return [item.id, item];
			}),
		);
		sourceIssues.value = issues;
		sourcesComplete.value = result.every((response) => {
			return response.status === 'fulfilled';
		});
	}
	async function refresh() {
		if (busy.value || pendingAction.value || deleteTarget.value) {
			return;
		}
		listController?.abort();
		listController = new AbortController();
		const current = ++epoch;
		loading.value = true;
		loadError.value = '';
		sources.value = {};
		sourcesComplete.value = false;
		void loadSources(current);
		try {
			const result = await listDrafts(listController.signal, deletedMode.value);
			if (!disposed && current === epoch) {
				data.value = result;
				preview.synchronize(result.drafts);
			}
		} catch (error) {
			if (!disposed && current === epoch) {
				loadError.value =
					error instanceof Error ? error.message : '草稿列表无法读取，请重试。';
			}
		} finally {
			if (current === epoch) {
				loading.value = false;
			}
		}
	}
	async function perform(action: DraftAction) {
		actionError.value = '';
		message.value = '';
		if (action.kind === 'new') {
			editor.newArticle();
			await router.push({ path: '/editor', query: { kind: 'article' } });
			return;
		}
		const target = action.document;
		const working = editor.workingDraft;
		if (
			action.kind === 'open' &&
			working.active &&
			!working.deleted &&
			!working.conflicted &&
			working.document?.id === target.id &&
			working.document.revision === target.revision &&
			editor.hasUnsavedEditing()
		) {
			await router.push({ path: '/editor', query: { kind: 'article', draftId: target.id } });
			return;
		}
		opening.value = target.id;
		openController?.abort();
		openController = new AbortController();
		const generation = editor.article.generation;
		try {
			const document = await readDraft(target.id, openController.signal);
			if (!disposed && generation === editor.article.generation) {
				if (action.kind === 'copy') {
					editor.newArticleFromDraft(document);
					await router.push({ path: '/editor', query: { kind: 'article' } });
				} else {
					editor.openWorkingDraft(document);
					await router.push({
						path: '/editor',
						query: { kind: 'article', draftId: document.id },
					});
				}
			}
		} catch (error) {
			if (!disposed) {
				actionError.value =
					(error instanceof Error ? error.message : '草稿无法打开。') +
					' 当前编辑内容已保留，可刷新列表后重试。';
			}
		} finally {
			opening.value = '';
		}
	}
	async function requestAction(action: DraftAction) {
		if (
			busy.value ||
			pendingAction.value ||
			deleteTarget.value ||
			(action.kind !== 'new' && deletedMode.value)
		) {
			return;
		}
		const keepsEditing =
			action.kind === 'open' &&
			editor.workingDraft.active &&
			!editor.workingDraft.deleted &&
			!editor.workingDraft.conflicted &&
			editor.workingDraft.document?.id === action.document.id &&
			editor.workingDraft.document.revision === action.document.revision;
		if (!keepsEditing && editor.hasUnsavedEditing()) {
			pendingAction.value = action;
			return;
		}
		await perform(action);
	}
	function cancelAction() {
		pendingAction.value = null;
	}
	async function confirmAction() {
		const action = pendingAction.value;
		if (action && !busy.value) {
			pendingAction.value = null;
			await perform(action);
		}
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
		await router.replace({ path: '/drafts', query: deleted ? { deleted: 'true' } : {} });
	}
	function requestDelete(document: DraftMetadata) {
		if (busy.value || pendingAction.value || deleteTarget.value || deletedMode.value) {
			return;
		}
		pauseToken = editor.pauseWorkingDraft(document.id);
		deleteTarget.value = document;
		deleteError.value = '';
		message.value = '';
		actionError.value = '';
	}
	function resume() {
		editor.resumeWorkingDraft(pauseToken);
		pauseToken = null;
	}
	function cancelDelete() {
		if (!mutating.value) {
			deleteTarget.value = null;
			deleteError.value = '';
			resume();
		}
	}
	async function deleteDraft() {
		const target = deleteTarget.value;
		if (!target || busy.value) {
			return;
		}
		pauseToken ??= editor.pauseWorkingDraft(target.id);
		mutating.value = target.id;
		editor.workingDraft.deleting = true;
		deleteError.value = '';
		let succeeded = false;
		try {
			const deleted = await changeDraftDeletion(target, true);
			editor.markWorkingDraftDeleted(deleted.id, deleted);
			pauseToken = null;
			if (!disposed) {
				if (preview.selected.value?.id === target.id) {
					preview.close();
				}
				deleteTarget.value = null;
				message.value = `“${draftName(deleted)}”已删除，可在“已删除”中恢复。`;
				succeeded = true;
			}
		} catch (error) {
			if (
				error instanceof DocumentRequestError &&
				['DRAFT_CONFLICT', 'DRAFT_NOT_FOUND', 'DRAFT_DELETED'].includes(error.code) &&
				editor.workingDraft.document?.id === target.id
			) {
				editor.workingDraft.conflicted = true;
				editor.workingDraft.paused = true;
				editor.workingDraft.failed = true;
				editor.workingDraft.message =
					'草稿版本需要重新核对。当前内容已保留，请重新打开，或另存为文章。';
				if (error.code === 'DRAFT_DELETED') {
					editor.markWorkingDraftDeleted(target.id);
				}
			}
			resume();
			if (!disposed) {
				deleteError.value =
					(error instanceof Error ? error.message : '删除失败，请重试。') +
					' 当前编辑内容仍保留；可取消并刷新核对。';
			}
		} finally {
			editor.workingDraft.deleting = false;
			mutating.value = '';
		}
		if (succeeded) {
			await refresh();
		}
	}
	async function restore(document: DraftMetadata) {
		if (busy.value || pendingAction.value || deleteTarget.value || !deletedMode.value) {
			return;
		}
		mutating.value = document.id;
		editor.workingDraft.deleting = true;
		actionError.value = '';
		message.value = '';
		let succeeded = false;
		try {
			const restored = await changeDraftDeletion(document, false);
			editor.markWorkingDraftRestored(restored);
			if (!disposed) {
				message.value = `“${draftName(restored)}”已恢复，请重新打开以继续编辑。`;
				succeeded = true;
			}
		} catch (error) {
			if (!disposed) {
				actionError.value =
					(error instanceof Error ? error.message : '恢复失败，请重试。') +
					' 当前编辑内容已保留，请刷新列表核对。';
			}
		} finally {
			editor.workingDraft.deleting = false;
			mutating.value = '';
		}
		if (succeeded) {
			if (deletedMode.value) {
				await switchMode(false);
			} else {
				await refresh();
			}
		}
	}
	onBeforeUnmount(() => {
		disposed = true;
		epoch++;
		listController?.abort();
		sourceController?.abort();
		openController?.abort();
		if (!mutating.value) {
			resume();
		}
	});
	watch(
		deletedMode,
		() => {
			listController?.abort();
			epoch++;
			preview.close();
			data.value = { drafts: [], issues: [] };
			if (!mutating.value) {
				cancelAction();
				cancelDelete();
			}
			void refresh();
		},
		{ immediate: true },
	);
	watch(
		() => {
			return editor.writing();
		},
		(writing, previous) => {
			if (
				previous &&
				!writing &&
				!disposed &&
				!loading.value &&
				!deleteTarget.value &&
				!mutating.value
			) {
				void refresh();
			}
		},
	);
	return {
		editor,
		preview,
		data,
		rows,
		loading,
		loadError,
		actionError,
		message,
		deletedMode,
		sourceDescription,
		busy,
		opening,
		mutating,
		pendingAction,
		deleteTarget,
		deleteError,
		refresh,
		switchMode,
		requestAction,
		cancelAction,
		confirmAction,
		requestDelete,
		cancelDelete,
		deleteDraft,
		restore,
	};
}
