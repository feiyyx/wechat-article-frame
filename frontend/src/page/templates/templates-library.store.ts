import {
	computed,
	ref,
	watch,
	onBeforeUnmount,
} from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type {
	TemplateList,
	TemplateMetadata,
	TemplateDocument,
} from '../../../../backend/app/lib/template-document';
import { templateMetadata } from '../../../../backend/app/lib/template-fields';
import { useDocumentListPreview } from '../../component/preview/document-list-preview.store';
import { useEditorDraftStore } from '../../store/editor.store';
import { useArchiveImport } from '../../component/editor/archive-import.store';
import { useSavedArchiveExport } from '../../component/editor/saved-archive-export.store';
import { useImportedPreview } from '../../component/editor/imported-preview.store';
import { exportSavedTemplate } from '../../request/archive';
import {
	listTemplates,
	readTemplate,
	renameTemplate,
	duplicateTemplate,
	changeTemplateDeletion,
	TemplateRequestError,
	createArticleFromTemplate,
} from '../../request/template';

export function useTemplateLibrary() {
	const route = useRoute();
	const router = useRouter();
	const draft = useEditorDraftStore();
	const deletedMode = computed(() => {
		return route.query.deleted === 'true';
	});
	const data = ref<TemplateList>({ templates: [], issues: [] });
	const loading = ref(false);
	const loadError = ref('');
	const actionError = ref('');
	const message = ref('');
	const archiveExport = useSavedArchiveExport<TemplateMetadata>({
		read: readTemplate,
		export: exportSavedTemplate,
		error: actionError,
		message,
	});
	const opening = ref('');
	const mutating = ref('');
	const renaming = ref(false);
	const renameTarget = ref<TemplateMetadata | null>(null);
	const renameName = ref('');
	const renameError = ref('');
	const deleteTarget = ref<TemplateMetadata | null>(null);
	const deleteError = ref('');
	const pendingOpen = ref<TemplateMetadata | null>(null);
	const articleTarget = ref<TemplateMetadata | null>(null);
	const articleName = ref('');
	const articleError = ref('');
	const creatingArticle = ref(false);
	const preview = useDocumentListPreview<TemplateDocument, TemplateMetadata>({
		read: readTemplate,
		metadata: templateMetadata,
		label: '模板',
	});
	let listController: AbortController | undefined;
	let openController: AbortController | undefined;
	let listEpoch = 0;
	let openEpoch = 0;
	let scope = 0;
	let disposed = false;
	const editingBusy = computed(() => {
		return (
			draft.writing() ||
			renaming.value ||
			!!opening.value ||
			!!mutating.value ||
			creatingArticle.value
		);
	});
	const importer = useArchiveImport(
		async (document) => {
			if (disposed) {
				return;
			}
			if (document.type === 'article') {
				await router.push({ path: '/articles', query: { imported: document.id } });
				return;
			}
			if (deletedMode.value) {
				await router.replace({ path: '/templates' });
			}
			await refresh();
			if (!disposed) {
				await preview.select(templateMetadata(document));
			}
		},
		{
			// An unconfirmed import must be checked in the real list, never re-sent.
			review: async () => {
				if (deletedMode.value) {
					await router.replace({ path: '/templates' });
				}
				await refresh();
			},
		},
	);
	const busy = computed(() => {
		return editingBusy.value || importer.busy.value || !!archiveExport.exporting.value;
	});
	const locked = computed(() => {
		return (
			busy.value ||
			loading.value ||
			!!renameTarget.value ||
			!!deleteTarget.value ||
			!!pendingOpen.value ||
			!!articleTarget.value ||
			!!importer.pending.value
		);
	});
	function protect(target: TemplateMetadata, error: unknown) {
		if (
			error instanceof TemplateRequestError &&
			['TEMPLATE_CONFLICT', 'TEMPLATE_DELETED', 'TEMPLATE_NOT_FOUND'].includes(error.code)
		) {
			draft.protectTemplate(target.id, target.revision, error.message);
		}
	}
	async function refresh() {
		if (
			editingBusy.value ||
			renameTarget.value ||
			deleteTarget.value ||
			pendingOpen.value ||
			articleTarget.value
		) {
			return;
		}
		listController?.abort();
		listController = new AbortController();
		const current = ++listEpoch;
		loading.value = true;
		loadError.value = '';
		try {
			const result = await listTemplates(listController.signal, deletedMode.value);
			if (!disposed && current === listEpoch) {
				data.value = result;
				preview.synchronize(result.templates);
			}
		} catch (error) {
			if (!disposed && current === listEpoch) {
				loadError.value =
					error instanceof Error ? error.message : '模板列表无法读取，请重试。';
			}
		} finally {
			if (current === listEpoch) {
				loading.value = false;
			}
		}
	}
	async function performOpen(target: TemplateMetadata) {
		const same =
			draft.template.document?.id === target.id &&
			draft.template.document.revision === target.revision &&
			!draft.template.conflicted &&
			!draft.template.deleted;
		if (same) {
			await router.push({ path: '/editor', query: { kind: 'template', id: target.id } });
			return;
		}
		const current = ++openEpoch;
		const before = draft.templateEditingFingerprint();
		const generation = draft.template.generation;
		openController = new AbortController();
		opening.value = target.id;
		actionError.value = '';
		try {
			const document = await readTemplate(target.id, openController.signal);
			if (!disposed && current === openEpoch) {
				if (
					before !== draft.templateEditingFingerprint() ||
					generation !== draft.template.generation
				) {
					actionError.value =
						'读取期间模板有新输入，未替换当前内容。请保留备份后重新打开。';
					return;
				}
				draft.openTemplate(document);
				await router.push({
					path: '/editor',
					query: { kind: 'template', id: document.id },
				});
			}
		} catch (error) {
			if (!disposed && current === openEpoch) {
				protect(target, error);
				actionError.value =
					(error instanceof Error ? error.message : '模板无法打开。') +
					' 当前编辑内容仍保留，请刷新列表。';
			}
		} finally {
			if (current === openEpoch) {
				opening.value = '';
			}
		}
	}
	async function requestOpen(target: TemplateMetadata) {
		if (locked.value || deletedMode.value) {
			return;
		}
		const keeps =
			draft.template.document?.id === target.id &&
			draft.template.document.revision === target.revision &&
			!draft.template.conflicted &&
			!draft.template.deleted;
		if (!keeps && draft.hasUnsavedEditing('template')) {
			pendingOpen.value = target;
			return;
		}
		await performOpen(target);
	}
	async function confirmOpen() {
		if (!pendingOpen.value || busy.value) {
			return;
		}
		const target = pendingOpen.value;
		pendingOpen.value = null;
		await performOpen(target);
	}
	function beginArticle(target: TemplateMetadata) {
		if (locked.value || deletedMode.value) {
			return;
		}
		articleTarget.value = target;
		articleName.value = target.name.slice(0, 117) + ' 文章';
		articleError.value = '';
		message.value = '';
		actionError.value = '';
	}
	function cancelArticle() {
		if (!creatingArticle.value) {
			articleTarget.value = null;
			articleError.value = '';
		}
	}
	async function confirmArticle() {
		const target = articleTarget.value;
		if (!target || busy.value || deletedMode.value) {
			return;
		}
		const current = scope;
		const before = draft.articleEditingFingerprint();
		const generation = draft.article.generation;
		creatingArticle.value = true;
		articleError.value = '';
		try {
			const article = await createArticleFromTemplate(target, articleName.value);
			if (
				!disposed &&
				current === scope &&
				before === draft.articleEditingFingerprint() &&
				generation === draft.article.generation
			) {
				articleTarget.value = null;
				draft.openArticle(article);
				await router.push({ path: '/editor', query: { kind: 'article', id: article.id } });
			} else if (!disposed) {
				articleTarget.value = null;
				message.value =
					'文章已创建。当前输入或页面已变化，未替换编辑内容；请到文章列表打开新文章。';
			}
		} catch (error) {
			protect(target, error);
			if (!disposed && current === scope) {
				articleError.value =
					(error instanceof Error ? error.message : '从模板新建文章失败。') +
					' 当前文章仍保留。结果不明时请先查看文章列表，避免重复创建。';
			}
		} finally {
			creatingArticle.value = false;
		}
	}
	function cancelOpen() {
		if (!busy.value) {
			pendingOpen.value = null;
		}
	}
	function startRename(target: TemplateMetadata) {
		if (locked.value || deletedMode.value) {
			return;
		}
		renameTarget.value = target;
		renameName.value = target.name;
		renameError.value = '';
		actionError.value = '';
		message.value = '';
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
		const current = scope;
		renaming.value = true;
		renameError.value = '';
		try {
			const result = await renameTemplate(target, renameName.value);
			draft.acceptTemplateRename(result, target.revision);
			if (!disposed && current === scope) {
				renameTarget.value = null;
				message.value = `“${result.name}”已重命名。`;
			}
		} catch (error) {
			protect(target, error);
			if (!disposed && current === scope) {
				renameError.value =
					(error instanceof Error ? error.message : '模板重命名失败。') +
					' 可取消并刷新列表核对。';
			}
		} finally {
			renaming.value = false;
		}
		if (!disposed && (!renameTarget.value || current !== scope)) {
			await refresh();
		}
	}
	function requestDelete(target: TemplateMetadata) {
		if (locked.value || deletedMode.value) {
			return;
		}
		deleteTarget.value = target;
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
	async function mutate(target: TemplateMetadata, action: 'delete' | 'restore' | 'copy') {
		if (
			busy.value ||
			loading.value ||
			renameTarget.value ||
			pendingOpen.value ||
			articleTarget.value ||
			(action === 'delete' ? deleteTarget.value?.id !== target.id : !!deleteTarget.value) ||
			(action === 'restore') !== deletedMode.value
		) {
			return;
		}
		const current = scope;
		mutating.value = target.id;
		actionError.value = '';
		deleteError.value = '';
		message.value = '';
		let succeeded = false;
		try {
			const result =
				action === 'copy'
					? await duplicateTemplate(target)
					: await changeTemplateDeletion(target, action === 'delete');
			if (action === 'delete') {
				draft.markTemplateDeleted(result);
			}
			if (action === 'restore') {
				draft.markTemplateRestored(result);
			}
			if (!disposed && current === scope) {
				if (action === 'delete') {
					if (preview.selected.value?.id === target.id) {
						preview.close();
					}
					deleteTarget.value = null;
				}
				message.value =
					action === 'copy'
						? `已创建“${result.name}”，原模板与当前编辑内容保持。`
						: action === 'restore'
							? `“${result.name}”已恢复，请重新打开继续编辑。`
							: `“${result.name}”已删除，可在“已删除”中恢复。`;
				succeeded = true;
			}
		} catch (error) {
			protect(target, error);
			if (!disposed && current === scope) {
				const detail =
					(error instanceof Error ? error.message : '模板操作失败。') +
					' 当前输入仍保留，请刷新列表核对结果。';
				if (action === 'delete') {
					deleteError.value = detail;
				} else {
					actionError.value = detail;
				}
			}
		} finally {
			mutating.value = '';
		}
		if (!disposed) {
			if (succeeded && action === 'restore' && current === scope) {
				await router.replace({ path: '/templates' });
			} else if (!deleteTarget.value) {
				await refresh();
			}
		}
	}
	async function confirmDelete() {
		if (deleteTarget.value) {
			await mutate(deleteTarget.value, 'delete');
		}
	}
	async function switchMode(deleted: boolean) {
		if (!locked.value && deleted !== deletedMode.value) {
			await router.replace({ path: '/templates', query: deleted ? { deleted: 'true' } : {} });
		}
	}
	watch(
		deletedMode,
		() => {
			archiveExport.reset();
			scope++;
			listEpoch++;
			openEpoch++;
			listController?.abort();
			openController?.abort();
			opening.value = '';
			preview.close();
			renameTarget.value = null;
			deleteTarget.value = null;
			pendingOpen.value = null;
			articleTarget.value = null;
			articleError.value = '';
			message.value = '';
			actionError.value = '';
			data.value = { templates: [], issues: [] };
			void refresh();
		},
		{ immediate: true },
	);
	watch(
		() => {
			return draft.template.saving;
		},
		(saving, previous) => {
			if (previous && !saving && !disposed) {
				void refresh();
			}
		},
	);
	onBeforeUnmount(() => {
		disposed = true;
		listEpoch++;
		openEpoch++;
		listController?.abort();
		openController?.abort();
	});
	useImportedPreview({
		refresh,
		items: () => {
			return data.value.templates;
		},
		select: preview.select,
		message: (value) => {
			message.value = value;
		},
	});
	return {
		importer,
		exporting: archiveExport.exporting,
		exportTemplate: archiveExport.download,
		exportFallback: archiveExport.fallback,
		backupSavedBody: archiveExport.backupBody,
		articleTarget,
		articleName,
		articleError,
		creatingArticle,
		beginArticle,
		cancelArticle,
		confirmArticle,
		data,
		loading,
		loadError,
		actionError,
		message,
		busy,
		locked,
		deletedMode,
		preview,
		renameTarget,
		renameName,
		renameError,
		renaming,
		startRename,
		cancelRename,
		rename,
		deleteTarget,
		deleteError,
		requestDelete,
		cancelDelete,
		confirmDelete,
		mutating,
		mutate,
		pendingOpen,
		requestOpen,
		confirmOpen,
		cancelOpen,
		opening,
		switchMode,
		refresh,
	};
}
