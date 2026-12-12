import {
	computed,
	ref,
	watch,
	onBeforeUnmount,
} from 'vue';
import {
	useRoute,
	useRouter,
	onBeforeRouteLeave,
	onBeforeRouteUpdate,
} from 'vue-router';
import { rememberEdit } from '../../store/recent-edit';
import { useEditorDraftStore } from '../../store/editor.store';
import { useImageStore } from '../../store/image.store';
import { waitImageImports, hasImageImports } from '../../component/editor/image-imports';
import { usePreviewSettingsStore } from '../../store/preview.store';
import { usePreviewSessionStore } from '../../store/preview-session.store';
import { readArticle, saveArticle, ArticleRequestError } from '../../request/article';
import { readDraft, saveDraft, readArticleDrafts } from '../../request/draft';
import type { DraftInput, DraftMetadata } from '../../../../backend/app/lib/draft-document';
import { useDraftAutosave } from './draft-autosave.store';
import { useEditorRecovery } from './editor-recovery.store';
import { useEditorExport } from './editor-export.store';
import { useTemplatePersistence } from './editor-template.store';
import { useSaveArticleTemplate } from './editor-save-template.store';
import { useTemplateApplication } from './editor-apply-template.store';
import { classifySaveFailure } from '../../store/save-failure';
import type { SaveFeedback } from './editor-save-feedback';

export function useEditorPage() {
	const route = useRoute();
	const router = useRouter();
	const draft = useEditorDraftStore();
	draft.ensureWorkingDraft();
	const previewSettings = usePreviewSettingsStore();
	const previewSession = usePreviewSessionStore();
	const previewOpen = computed(() => {
		return previewSettings.editorPreviewOpen;
	});
	const loading = ref(false);
	const loadError = ref('');
	const pendingLoad = ref(false);
	const pendingDraft = ref<{
		target: DraftMetadata;
		sent: DraftInput;
		generation: number;
		epoch: number;
		overwrite: boolean;
	} | null>(null);
	const draftSuccess = ref('');
	let successTimer: ReturnType<typeof setTimeout> | undefined;
	function dismissDraftSuccess() {
		clearTimeout(successTimer);
		draftSuccess.value = '';
	}
	let loadEpoch = 0;
	let loadController: AbortController | undefined;
	let disposed = false;
	const kind = computed(() => {
		return route.query.kind === 'template' ? 'template' : 'article';
	});
	const metadata = computed(() => {
		return draft[kind.value].metadata;
	});
	const saveAsTemplate = useSaveArticleTemplate(() => {
		return (
			kind.value === 'article' &&
			!loading.value &&
			!pendingLoad.value &&
			!pendingDraft.value &&
			!loadError.value
		);
	});
	const application = useTemplateApplication(() => {
		return (
			kind.value === 'article' &&
			!loading.value &&
			!pendingLoad.value &&
			!pendingDraft.value &&
			!loadError.value &&
			!saveAsTemplate.busy.value
		);
	});
	const title = computed(() => {
		return kind.value === 'template' ? '编辑模板' : '写文章';
	});
	const archive = useEditorExport(() => {
		return kind.value;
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
		return (
			metadata.value.title.trim() ||
			documentTitle.value.trim() ||
			(kind.value === 'template' ? '模板标题' : '文章标题')
		);
	});
	const dirty = computed(() => {
		return draft.articleDirty();
	});
	const workingDirty = computed(() => {
		return draft.workingDirty();
	});
	const articleSaveBusy = computed(() => {
		return (
			draft.article.saving ||
			draft.workingDraft.deleting ||
			(draft.workingDraft.saving && !draft.workingDraft.automatic)
		);
	});
	const recovery = useEditorRecovery({
		kind: () => {
			return kind.value;
		},
		context: () => {
			if (kind.value === 'template') {
				return typeof route.query.id === 'string'
					? `template:${route.query.id}`
					: 'new:template';
			}
			return typeof route.query.draftId === 'string'
				? `article-draft:${route.query.draftId}`
				: typeof route.query.id === 'string'
					? `article:${route.query.id}`
					: `new:${kind.value}`;
		},
		// The local snapshot stays readable when the detail request fails; only the
		// server round trip is unavailable then, so the two abilities differ.
		viewable: () => {
			return !loading.value && !pendingLoad.value;
		},
		writable: () => {
			return !loading.value && !pendingLoad.value && !loadError.value;
		},
		verified: () => {
			// A successful revision check during restore proves the detail endpoint works.
			loadError.value = '';
		},
	});
	const template = useTemplatePersistence({
		active: () => {
			return kind.value === 'template';
		},
		loading,
		error: loadError,
		pending: pendingLoad,
		checkpoint: checkpointBeforeReplace,
	});
	async function leave() {
		if (!draft.hasUnsavedEditing(kind.value)) {
			return true;
		}
		if (
			!window.confirm(
				'当前有尚未保存到服务器的新修改。是否离开？本机恢复快照不能替代服务器保存。',
			)
		) {
			return false;
		}
		await recovery.flush();
		return true;
	}
	onBeforeRouteLeave(async (to) => {
		// Both preview routes leave the working document and its save baselines in memory.
		if (to.name === 'preview' || to.name === 'article-preview') {
			await recovery.flush();
			return true;
		}
		return leave();
	});
	onBeforeRouteUpdate(async (to, from) => {
		if ((to.query.kind === 'template') !== (from.query.kind === 'template')) {
			return leave();
		}
		return true;
	});
	function autosaveIdentity() {
		const working = draft.workingDraft;
		return !disposed &&
			kind.value === 'article' &&
			!draft.article.saving &&
			!application.open.value &&
			!loading.value &&
			!loadError.value &&
			!pendingLoad.value &&
			!pendingDraft.value &&
			!recovery.blocking.value &&
			working.active &&
			working.document &&
			!working.deleted &&
			!working.paused &&
			!working.conflicted &&
			route.query.id === undefined &&
			route.query.draftId === working.document.id
			? `${draft.article.generation}:${working.document.id}`
			: '';
	}
	async function autosave() {
		if (!autosaveIdentity() || draft.writing() || !workingDirty.value) {
			return;
		}
		const working = draft.workingDraft;
		const generation = draft.article.generation;
		working.saving = true;
		working.automatic = true;
		working.message = '';
		try {
			await writeDraft(
				draft.workingSnapshot(),
				working.document,
				generation,
				loadEpoch,
				false,
				true,
			);
		} finally {
			draft.workingDraft.saving = false;
			draft.workingDraft.automatic = false;
		}
	}
	const { elapsed } = useDraftAutosave({
		identity: autosaveIdentity,
		updatedAt: () => {
			return kind.value === 'article' ? draft.workingDraft.document?.updatedAt : undefined;
		},
		check: autosave,
		checkOnReturn: draft.workingDraft.active,
	});
	const saveStatus = computed(() => {
		if (kind.value === 'template') {
			return draft.template.deleted
				? '已删除'
				: draft.template.restored
					? '已恢复，待重新打开'
					: draft.template.saving
						? '保存中'
						: draft.template.failed
							? '保存失败'
							: draft.templateDirty()
								? '未保存'
								: '已保存';
		}
		return draft.article.deleted
			? '已删除'
			: draft.article.saving
				? '保存中'
				: draft.article.failed
					? '保存失败'
					: dirty.value
						? '未保存'
						: '已保存';
	});
	const workingStatus = computed(() => {
		return draft.workingDraft.deleted
			? draft.workingDraft.restored
				? '草稿已恢复，待重新打开'
				: '草稿已删除'
			: draft.workingDraft.saving
				? '草稿保存中'
				: draft.workingDraft.failed
					? '草稿保存失败'
					: !draft.workingDraft.active
							? draft.workingDraft.document
								? '草稿副本仍保留'
								: ''
							: `草稿于 ${elapsed.value} 秒前保存`;
	});
	const draftStateNote = computed(() => {
		const state = draft.article.draftState;
		return state?.status === 'unavailable'
			? `${state.message} 保存草稿前会重新核对来源文章，不会把未知状态当成没有草稿。`
			: '';
	});
	// The bottom bar is what the author is looking at while saving, so a failure is
	// repeated there with the one action that resolves it.
	const saveFeedback = computed<SaveFeedback | null>(() => {
		const current = kind.value === 'template' ? draft.template : draft.article;
		if (current.failed && current.message) {
			return { failure: current.failure ?? '', message: current.message };
		}
		if (kind.value === 'article' && draft.workingDraft.failed && draft.workingDraft.message) {
			return {
				failure: draft.workingDraft.failure ?? '',
				message: draft.workingDraft.message,
			};
		}
		return null;
	});
	async function load(force = false) {
		template.cancelRead();
		pendingDraft.value = null;
		dismissDraftSuccess();
		loadController?.abort();
		const epoch = ++loadEpoch;
		loadError.value = '';
		loading.value = false;
		pendingLoad.value = false;
		if (kind.value !== 'article') {
			await template.load(force);
			return;
		}
		const id = route.query.id;
		const draftId = route.query.draftId;
		if (id !== undefined && draftId !== undefined) {
			loadError.value = '文章 ID 和草稿 ID 不能同时指定，当前编辑内容已保留。';
			return;
		}
		if (id === undefined && draftId === undefined) {
			if (draft.workingDraft.active && draft.workingDraft.document) {
				await router.replace({
					path: '/editor',
					query: { kind: 'article', draftId: draft.workingDraft.document.id },
				});
			} else if (draft.article.document) {
				await router.replace({
					path: '/editor',
					query: { kind: 'article', id: draft.article.document.id },
				});
			}
			return;
		}
		const target = draftId ?? id;
		if (typeof target !== 'string' || !target) {
			loadError.value = '文档链接中的 ID 不正确，请检查链接；当前内容已保留。';
			return;
		}
		const same =
			draftId !== undefined
				? draft.workingDraft.active && draft.workingDraft.document?.id === target
				: !draft.workingDraft.active && draft.article.document?.id === target;
		if (!force && same) {
			return;
		}
		if (!force && draft.hasUnsavedEditing()) {
			pendingLoad.value = true;
			return;
		}
		loading.value = true;
		const before = draft.articleEditingFingerprint();
		loadController = new AbortController();
		try {
			if (draftId !== undefined) {
				const document = await readDraft(target, loadController.signal);
				if (!disposed && loadEpoch === epoch) {
					if (before !== draft.articleEditingFingerprint()) {
						await recovery.flush();
						if (!disposed && loadEpoch === epoch) {
							loadError.value =
								'读取期间有新输入，未替换当前内容。请保留备份后重新打开。';
						}
						return;
					}
					draft.openWorkingDraft(document);
					recovery.message.value = '';
				}
			} else {
				const document = await readArticle(target, loadController.signal);
				if (!disposed && loadEpoch === epoch) {
					if (before !== draft.articleEditingFingerprint()) {
						await recovery.flush();
						if (!disposed && loadEpoch === epoch) {
							loadError.value =
								'读取期间有新输入，未替换当前内容。请保留备份后重新打开。';
						}
						return;
					}
					draft.openArticle(document);
					recovery.message.value = '';
				}
			}
		} catch (error) {
			if (!disposed && loadEpoch === epoch) {
				if (error instanceof ArticleRequestError && error.code === 'ARTICLE_DELETED') {
					draft.markArticleDeleted(target);
				}
				loadError.value =
					(error instanceof Error ? error.message : '文章无法打开。') +
					' 当前草稿未被覆盖。';
			}
		} finally {
			if (loadEpoch === epoch) {
				loading.value = false;
			}
		}
	}
	watch(
		() => {
			return [kind.value, route.query.id, route.query.draftId, route.query.new];
		},
		() => {
			void load();
		},
		{ immediate: true },
	);
	watch(
		() => {
			return [kind.value, loading.value, pendingLoad.value, loadError.value];
		},
		() => {
			if (!loading.value && !pendingLoad.value && !loadError.value) {
				previewSession.remember(kind.value);
			}
		},
		{ immediate: true, flush: 'post' },
	);
	// Record a successful editor entry, never a read-only preview or a timer tick.
	watch(
		() => {
			if (kind.value !== 'article' || loading.value || loadError.value || pendingLoad.value) {
				return '';
			}
			const working = draft.workingDraft;
			if (
				working.active &&
				!working.deleted &&
				working.document &&
				route.query.draftId === working.document.id
			) {
				return `draft:${working.document.id}`;
			}
			if (
				!working.active &&
				!draft.article.deleted &&
				draft.article.document &&
				route.query.id === draft.article.document.id
			) {
				return `article:${draft.article.document.id}`;
			}
			return '';
		},
		(target) => {
			if (target) {
				rememberEdit(
					target.startsWith('draft:') ? 'draft' : 'article',
					target.slice(target.indexOf(':') + 1),
				);
			}
		},
		{ immediate: true, flush: 'post' },
	);
	onBeforeUnmount(() => {
		disposed = true;
		loadController?.abort();
		loadEpoch++;
		dismissDraftSuccess();
	});
	async function prepareImages(generation: number, epoch: number) {
		const images = useImageStore();
		const context = images.article;
		do {
			await waitImageImports(context);
			await images.wait('article', () => {
				return draft.drafts.article;
			});
		} while (hasImageImports(context));
		if (
			disposed ||
			generation !== draft.article.generation ||
			epoch !== loadEpoch ||
			kind.value !== 'article'
		) {
			throw new Error('文档已切换，保存已取消。');
		}
		draft.update('article', images.normalize('article', draft.drafts.article));
		images.validate('article', draft.drafts.article);
	}
	async function persist(asCopy: boolean) {
		if (
			kind.value !== 'article' ||
			articleSaveBusy.value ||
			pendingLoad.value ||
			pendingDraft.value ||
			loading.value ||
			(!asCopy &&
				(loadError.value ||
					draft.article.conflicted ||
					draft.article.deleted ||
					(draft.workingDraft.active && draft.workingDraft.deleted)))
		) {
			return;
		}
		const generation = draft.article.generation;
		const epoch = loadEpoch;
		draft.article.saving = true;
		draft.article.message = '';
		draft.article.failure = '';
		let document: ReturnType<typeof draft.articleSaveTarget> = null;
		try {
			if (draft.workingDraft.saving) {
				await new Promise<void>((resolve) => {
					const stop = watch(
						() => {
							return draft.workingDraft.saving;
						},
						(saving) => {
							if (!saving) {
								stop();
								resolve();
							}
						},
						{ flush: 'sync' },
					);
				});
			}
			if (
				disposed ||
				generation !== draft.article.generation ||
				epoch !== loadEpoch ||
				kind.value !== 'article'
			) {
				return;
			}
			if (!asCopy && draft.workingDraft.active && draft.workingDraft.conflicted) {
				throw new ArticleRequestError(
					'DRAFT_CONFLICT',
					'草稿修订已变化，请重新打开核对，或另存为副本。当前内容已保留。',
				);
			}
			await prepareImages(generation, epoch);
			const original = draft.articleSnapshot();
			const sent = asCopy
				? { ...original, name: (original.name || '未命名文章').slice(0, 117) + ' 副本' }
				: original;
			const source = draft.articleSaveTarget();
			document = asCopy ? null : source;
			const sourceId = source?.id;
			const saved = await saveArticle(sent, document);
			if (asCopy && saved.id === sourceId) {
				throw new ArticleRequestError(
					'INVALID_RESPONSE',
					'副本返回了原文章 ID，请刷新列表核对。当前内容已保留。',
				);
			}
			if (
				draft.acceptSave(saved, sent, generation, original) &&
				!disposed &&
				loadEpoch === epoch &&
				kind.value === 'article'
			) {
				recovery.message.value = '';
				await router.replace({ path: '/editor', query: { kind: 'article', id: saved.id } });
			}
		} catch (error) {
			if (draft.article.generation === generation) {
				if (
					error instanceof ArticleRequestError &&
					draft.workingDraft.active &&
					[
						'ARTICLE_CONFLICT',
						'ARTICLE_DELETED',
						'ARTICLE_NOT_FOUND',
						'DRAFT_CONFLICT',
					].includes(error.code)
				) {
					draft.workingDraft.paused = true;
					draft.article.conflicted = true;
				}
				if (error instanceof ArticleRequestError && error.code === 'ARTICLE_CONFLICT') {
					draft.article.conflicted = true;
				}
				if (
					error instanceof ArticleRequestError &&
					error.code === 'ARTICLE_DELETED' &&
					document
				) {
					draft.markArticleDeleted(document.id);
				}
				draft.article.failed = true;
				draft.article.failure = classifySaveFailure(error);
				draft.article.message =
					error instanceof Error ? error.message : '保存失败，当前草稿已保留，请重试。';
			}
		} finally {
			draft.article.saving = false;
		}
	}
	async function save() {
		if (kind.value === 'template') {
			await template.save();
			return;
		}
		await persist(false);
	}
	async function saveCopy() {
		await persist(true);
	}
	async function keepDraft() {
		if (
			kind.value !== 'article' ||
			draft.writing() ||
			loading.value ||
			loadError.value ||
			pendingLoad.value ||
			(draft.workingDraft.active && draft.workingDraft.deleted) ||
			pendingDraft.value
		) {
			return;
		}
		const generation = draft.article.generation;
		const epoch = loadEpoch;
		draft.workingDraft.saving = true;
		draft.workingDraft.message = '';
		draft.workingDraft.failure = '';
		dismissDraftSuccess();
		try {
			await prepareImages(generation, epoch);
			const sent = draft.workingSnapshot();
			let previous = draft.workingDraft.active ? draft.workingDraft.document : null;
			const source = !draft.workingDraft.active ? draft.article.document : null;
			if (source) {
				const state = await readArticleDrafts(source.id);
				if (disposed || draft.article.generation !== generation || loadEpoch !== epoch) {
					return;
				}
				draft.article.draftState = { status: 'available', ...state };
				if (state.issues.length) {
					throw new ArticleRequestError(
						'DRAFT_STATE_UNAVAILABLE',
						'部分草稿无法读取，不能确认覆盖目标。请检查草稿列表后重试，当前内容已保留。',
					);
				}
				const retained = draft.workingDraft.deleted ? null : draft.workingDraft.document;
				const target =
					state.drafts[0] ?? (retained?.sourceArticleId === null ? retained : null);
				if (target) {
					pendingDraft.value = {
						target,
						sent,
						generation,
						epoch,
						overwrite: true,
					};
					return;
				}
				previous = null;
			} else if (previous) {
				pendingDraft.value = {
					target: previous,
					sent,
					generation,
					epoch,
					overwrite: false,
				};
				return;
			}
			await writeDraft(sent, previous, generation, epoch);
		} catch (error) {
			draftFailure(error, generation);
		} finally {
			draft.workingDraft.saving = false;
		}
	}
	function draftFailure(error: unknown, generation: number) {
		if (draft.article.generation === generation) {
			if (
				error instanceof ArticleRequestError &&
				error.code === 'DRAFT_DELETED' &&
				draft.workingDraft.document
			) {
				draft.markWorkingDraftDeleted(draft.workingDraft.document.id);
				return;
			}
			draft.workingDraft.failed = true;
			draft.workingDraft.failure = classifySaveFailure(error);
			draft.workingDraft.conflicted =
				error instanceof ArticleRequestError &&
				[
					'DRAFT_CONFLICT',
					'DRAFT_DELETED',
					'DRAFT_SOURCE_CHANGED',
					'DRAFT_EXISTS',
					'DRAFT_RETAINED',
					'DRAFT_NOT_FOUND',
					'ARTICLE_CONFLICT',
				].includes(error.code);
			if (draft.workingDraft.conflicted) {
				draft.workingDraft.paused = true;
			}
			draft.workingDraft.message =
				error instanceof Error ? error.message : '草稿保存失败，当前内容已保留。';
		}
	}
	async function writeDraft(
		sent: DraftInput,
		previous: DraftMetadata | null,
		generation: number,
		epoch: number,
		overwrite = false,
		automatic = false,
	) {
		try {
			await prepareImages(generation, epoch);
			const images = useImageStore();
			const content = images.normalize('article', sent.content);
			sent = { ...sent, content, resources: images.validate('article', content) };
			const saved = await saveDraft(sent, previous, overwrite);
			if (
				draft.acceptWorkingSave(saved, sent, generation) &&
				!disposed &&
				loadEpoch === epoch &&
				kind.value === 'article'
			) {
				recovery.message.value = '';
				draft.workingDraft.message = '';
				if (!automatic) {
					await router.replace({
						path: '/editor',
						query: { kind: 'article', draftId: saved.id },
					});
					draftSuccess.value = draft.workingDirty()
						? '已保存发起请求时的草稿，之后的修改仍未保存为草稿。'
						: '草稿已保存到服务器，来源文章未被修改。';
					successTimer = setTimeout(dismissDraftSuccess, 3000);
				}
			}
		} catch (error) {
			draftFailure(error, generation);
		}
	}
	function cancelDraft() {
		pendingDraft.value = null;
	}
	async function confirmDraft() {
		const pending = pendingDraft.value;
		if (!pending || draft.writing()) {
			return;
		}
		pendingDraft.value = null;
		if (
			disposed ||
			pending.generation !== draft.article.generation ||
			pending.epoch !== loadEpoch
		) {
			return;
		}
		draft.workingDraft.saving = true;
		draft.workingDraft.message = '';
		draft.workingDraft.failure = '';
		try {
			await writeDraft(
				pending.sent,
				pending.target,
				pending.generation,
				pending.epoch,
				pending.overwrite,
			);
		} finally {
			draft.workingDraft.saving = false;
		}
	}
	async function cancelLoad() {
		pendingLoad.value = false;
		if (kind.value === 'template') {
			await router.replace({
				path: '/editor',
				query: {
					kind: 'template',
					...(draft.template.document ? { id: draft.template.document.id } : {}),
				},
			});
			return;
		}
		const working = draft.workingDraft;
		const query =
			working.active && working.document
				? { kind: 'article', draftId: working.document.id }
				: draft.article.document
					? { kind: 'article', id: draft.article.document.id }
					: { kind: 'article' };
		await router.replace({ path: '/editor', query });
	}
	async function confirmLoad() {
		if (!draft.writing()) {
			if (!(await checkpointBeforeReplace())) {
				return;
			}
			await load(true);
		}
	}
	async function checkpointBeforeReplace() {
		const targetKind = kind.value;
		const fingerprint = () => {
			return targetKind === 'article'
				? draft.articleEditingFingerprint()
				: draft.templateEditingFingerprint();
		};
		const before = fingerprint();
		const generation = draft[targetKind].generation;
		const epoch = loadEpoch;
		await recovery.flush();
		if (
			disposed ||
			epoch !== loadEpoch ||
			targetKind !== kind.value ||
			generation !== draft[targetKind].generation
		) {
			return false;
		}
		if (before !== fingerprint()) {
			draft[targetKind].message = '备份期间有新输入或文档变化，已取消替换并保留当前内容。';
			return false;
		}
		return true;
	}
	function updateMetadata(field: 'title' | 'author' | 'previewDate', event: Event) {
		if (event.target instanceof HTMLInputElement) {
			if (field === 'previewDate') {
				metadata.value.previewDate = event.target.value || null;
			} else {
				metadata.value[field] = event.target.value;
			}
		}
	}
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
		dirty,
		saveAsTemplate,
		application,
		metadata,
		reloadTemplate: () => {
			pendingLoad.value = true;
		},
		draft,
		archive,
		recovery,
		loading,
		loadError,
		saveStatus,
		articleSaveBusy,
		save,
		saveCopy,
		keepDraft,
		workingStatus,
		draftStateNote,
		saveFeedback,
		workingDirty,
		elapsed,
		pendingDraft,
		cancelDraft,
		confirmDraft,
		draftSuccess,
		dismissDraftSuccess,
		pendingLoad,
		cancelLoad,
		confirmLoad,
		updateMetadata,
		title,
		html,
		kind,
		kindLink,
		previewOpen,
		togglePreview: previewSettings.toggleEditorPreview,
		documentTitle,
		previewTitle,
		updateTitle,
	};
}
