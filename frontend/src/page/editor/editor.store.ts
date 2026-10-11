import {
	computed,
	ref,
	watch,
	onBeforeUnmount,
} from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useEditorDraftStore } from '../../store/editor.store';
import { usePreviewSettingsStore } from '../../store/preview.store';
import { readArticle, saveArticle, ArticleRequestError } from '../../request/article';

export function useEditorPage() {
	const route = useRoute();
	const router = useRouter();
	const draft = useEditorDraftStore();
	const previewSettings = usePreviewSettingsStore();
	const previewOpen = computed(() => {
		return previewSettings.editorPreviewOpen;
	});
	const loading = ref(false);
	const loadError = ref('');
	let loadEpoch = 0;
	let loadController: AbortController | undefined;
	let disposed = false;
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
		return (
			(kind.value === 'article' ? draft.article.metadata.title.trim() : '') ||
			documentTitle.value.trim() ||
			(kind.value === 'template' ? '模板标题' : '文章标题')
		);
	});
	const dirty = computed(() => {
		return draft.articleDirty();
	});
	const saveStatus = computed(() => {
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
	async function load(force = false) {
		loadController?.abort();
		const epoch = ++loadEpoch;
		loadError.value = '';
		loading.value = false;
		if (kind.value !== 'article') {
			if (route.query.id) {
				loadError.value = '模板读取尚未开放，请通过文章模式打开已保存文章。';
			}
			return;
		}
		const id = route.query.id;
		if (id === undefined) {
			if (draft.article.document) {
				await router.replace({
					path: '/editor',
					query: { kind: 'article', id: draft.article.document.id },
				});
			}
			return;
		}
		if (typeof id !== 'string' || !id) {
			loadError.value = '文章链接中的 ID 不正确，请检查链接；当前草稿已保留。';
			return;
		}
		if (!force && draft.article.document?.id === id) {
			return;
		}
		loading.value = true;
		loadController = new AbortController();
		try {
			const document = await readArticle(id, loadController.signal);
			if (!disposed && loadEpoch === epoch) {
				draft.openArticle(document);
			}
		} catch (error) {
			if (!disposed && loadEpoch === epoch) {
				if (error instanceof ArticleRequestError && error.code === 'ARTICLE_DELETED') {
					draft.markArticleDeleted(id);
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
			return [kind.value, route.query.id];
		},
		() => {
			void load();
		},
		{ immediate: true },
	);
	onBeforeUnmount(() => {
		disposed = true;
		loadController?.abort();
		loadEpoch++;
	});
	async function persist(asCopy: boolean) {
		if (
			kind.value !== 'article' ||
			draft.article.saving ||
			loading.value ||
			(!asCopy && (loadError.value || draft.article.deleted))
		) {
			return;
		}
		const original = draft.articleSnapshot();
		const sent = asCopy
			? { ...original, name: (original.name || '未命名文章').slice(0, 117) + ' 副本' }
			: original;
		const document = asCopy ? null : draft.article.document;
		const sourceId = draft.article.document?.id;
		const generation = draft.article.generation;
		const epoch = loadEpoch;
		draft.article.saving = true;
		draft.article.message = '';
		try {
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
				await router.replace({ path: '/editor', query: { kind: 'article', id: saved.id } });
			}
		} catch (error) {
			if (draft.article.generation === generation) {
				if (
					error instanceof ArticleRequestError &&
					error.code === 'ARTICLE_DELETED' &&
					document
				) {
					draft.markArticleDeleted(document.id);
				}
				draft.article.failed = true;
				draft.article.message =
					error instanceof Error ? error.message : '保存失败，当前草稿已保留，请重试。';
			}
		} finally {
			draft.article.saving = false;
		}
	}
	async function save() {
		await persist(false);
	}
	async function saveCopy() {
		await persist(true);
	}
	async function newArticle() {
		if (draft.article.saving || loading.value) {
			return;
		}
		if (
			dirty.value &&
			!window.confirm('当前文章有未保存内容，新建文章将替换当前草稿。是否继续？')
		) {
			return;
		}
		draft.newArticle();
		await router.replace({ path: '/editor', query: { kind: 'article' } });
	}
	async function reopen() {
		if (
			!loadError.value &&
			dirty.value &&
			!window.confirm('重新打开会替换当前未保存修改。是否读取最近保存的版本？')
		) {
			return;
		}
		await load(true);
	}
	function updateMetadata(field: 'title' | 'author' | 'previewDate', event: Event) {
		if (event.target instanceof HTMLInputElement) {
			if (field === 'previewDate') {
				draft.article.metadata.previewDate = event.target.value || null;
			} else {
				draft.article.metadata[field] = event.target.value;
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
		draft,
		loading,
		loadError,
		saveStatus,
		save,
		saveCopy,
		newArticle,
		reopen,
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
