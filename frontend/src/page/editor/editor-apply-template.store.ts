import {
	computed,
	ref,
	shallowRef,
	watch,
	nextTick,
	onBeforeUnmount,
} from 'vue';
import type { Editor } from 'tinymce';
import type { TemplateDocument, TemplateList } from '../../../../backend/app/lib/template-document';
import { imageReferenceError } from '../../../../backend/app/lib/image-policy';
import { templateMetadata } from '../../../../backend/app/lib/template-fields';
import { cleanArticleHtml } from '../../component/editor/sanitize-html';
import { useEditorDraftStore } from '../../store/editor.store';
import { referencedImages, useImageStore } from '../../store/image.store';
import { listTemplates, prepareTemplateApplication } from '../../request/template';

// Keep the complete resource pool for earlier undo levels; saving projects only the current body.
export function prepareTemplateBody(
	source: TemplateDocument,
	existing: TemplateDocument['resources'],
) {
	const content = cleanArticleHtml(source.content).html;
	const resources = referencedImages(content, source.resources);
	const sources = Array.from(
		new DOMParser().parseFromString(content, 'text/html').querySelectorAll('img'),
		(image) => {
			return image.getAttribute('src') ?? '';
		},
	);
	const invalid = imageReferenceError(sources, resources);
	if (invalid) {
		throw new Error(invalid);
	}
	const merged = new Map(
		existing.map((resource) => {
			return [resource.id, resource];
		}),
	);
	for (const resource of resources) {
		const previous = merged.get(resource.id);
		if (previous && JSON.stringify(previous) !== JSON.stringify(resource)) {
			throw new Error('图片资源描述不一致，请先保留备份并重新打开文章。');
		}
		merged.set(resource.id, resource);
	}
	return { content, resources: [...merged.values()] };
}

export function useTemplateApplication(available: () => boolean) {
	const draft = useEditorDraftStore(),
		images = useImageStore();
	const editor = shallowRef<Editor>();
	const open = ref(false),
		loading = ref(false),
		reading = ref(false),
		busy = ref(false);
	const data = ref<TemplateList>({ templates: [], issues: [] });
	const selectedId = ref(''),
		selected = shallowRef<TemplateDocument | null>(null);
	const error = ref(''),
		listError = ref(''),
		message = ref('');
	let disposed = false,
		epoch = 0;
	let controller: AbortController | undefined;
	const ready = computed(() => {
		return !!editor.value?.initialized && !editor.value.removed;
	});
	const blocked = computed(() => {
		return loading.value || reading.value || busy.value || draft.writing();
	});
	function current() {
		return !disposed && available() && ready.value;
	}
	function cancelRequests() {
		epoch++;
		controller?.abort();
	}
	function close() {
		if (busy.value) {
			return;
		}
		cancelRequests();
		open.value = false;
		loading.value = false;
		reading.value = false;
	}
	async function refresh() {
		if (!open.value || busy.value || draft.writing()) {
			return;
		}
		cancelRequests();
		const request = epoch;
		controller = new AbortController();
		selected.value = null;
		selectedId.value = '';
		error.value = '';
		listError.value = '';
		loading.value = true;
		reading.value = false;
		try {
			const result = await listTemplates(controller.signal);
			if (current() && request === epoch && open.value) {
				data.value = result;
			}
		} catch (failure) {
			if (current() && request === epoch && open.value) {
				listError.value =
					failure instanceof Error ? failure.message : '模板列表无法读取，请重试。';
			}
		} finally {
			if (request === epoch) {
				loading.value = false;
			}
		}
	}
	async function begin() {
		if (!current() || blocked.value) {
			return;
		}
		message.value = '';
		open.value = true;
		data.value = { templates: [], issues: [] };
		await refresh();
	}
	async function choose(id: string) {
		if (!open.value || loading.value || busy.value || draft.writing()) {
			return;
		}
		cancelRequests();
		const request = epoch;
		selectedId.value = id;
		selected.value = null;
		error.value = '';
		const target = data.value.templates.find((item) => {
			return item.id === id;
		});
		if (!target) {
			reading.value = false;
			return;
		}
		reading.value = true;
		controller = new AbortController();
		try {
			const result = await prepareTemplateApplication(target, controller.signal);
			if (current() && request === epoch && open.value) {
				selected.value = result;
			}
		} catch (failure) {
			if (current() && request === epoch && open.value) {
				error.value =
					(failure instanceof Error ? failure.message : '模板无法读取。') +
					' 当前文章未修改，可重新选择或刷新列表。';
			}
		} finally {
			if (request === epoch) {
				reading.value = false;
			}
		}
	}
	async function confirm() {
		const target = selected.value,
			instance = editor.value;
		if (!open.value || !target || !instance || !current() || blocked.value) {
			return;
		}
		const request = epoch,
			generation = draft.article.generation,
			context = images.article;
		const before = draft.articleEditingFingerprint(),
			bodyBefore = instance.getContent();
		busy.value = true;
		error.value = '';
		controller = new AbortController();
		const active = () => {
			return (
				current() &&
				open.value &&
				request === epoch &&
				generation === draft.article.generation &&
				images.article === context &&
				editor.value === instance
			);
		};
		try {
			// Recheck the version and bytes when confirming; selection may have been open for a while.
			const source = await prepareTemplateApplication(
				templateMetadata(target),
				controller.signal,
			);
			if (!active()) {
				return;
			}
			if (
				before !== draft.articleEditingFingerprint() ||
				bodyBefore !== instance.getContent()
			) {
				throw new Error('准备期间文章有新输入，请核对后重新确认。');
			}
			const prepared = prepareTemplateBody(source, context.resources);
			const previousResources = context.resources;
			context.resources = prepared.resources;
			try {
				instance.undoManager.add();
				instance.undoManager.transact(() => {
					instance.setContent(prepared.content);
					instance.selection.select(instance.getBody(), true);
					instance.selection.collapse(true);
				});
				draft.update('article', instance.getContent());
			} catch (failure) {
				context.resources = previousResources;
				instance.undoManager.ignore(() => {
					return instance.setContent(bodyBefore);
				});
				draft.update('article', bodyBefore);
				throw failure;
			}
			if (draft.workingDraft.active) {
				draft.workingDraft.paused = true;
				draft.workingDraft.pausedForTemplate = true;
				draft.workingDraft.message =
					'已应用模板，草稿自动保存已暂停；请核对或撤销后手动保存草稿。';
			}
			open.value = false;
			message.value = `已应用模板“${source.name}”。可在编辑器中撤销或重做，请核对后手动保存文章或草稿。`;
			await nextTick();
			if (current() && generation === draft.article.generation && editor.value === instance) {
				instance.focus();
				instance.nodeChanged();
			}
		} catch (failure) {
			if (active()) {
				error.value =
					(failure instanceof Error ? failure.message : '模板应用失败。') +
					' 当前文章已保留。';
			}
		} finally {
			busy.value = false;
		}
	}
	watch(
		() => {
			return [draft.article.generation, images.article, available()];
		},
		() => {
			cancelRequests();
			open.value = false;
			selected.value = null;
			selectedId.value = '';
			loading.value = false;
			reading.value = false;
			error.value = '';
			message.value = '';
		},
		{ flush: 'sync' },
	);
	onBeforeUnmount(() => {
		disposed = true;
		cancelRequests();
	});
	return {
		editor,
		ready,
		open,
		loading,
		reading,
		busy,
		blocked,
		data,
		selectedId,
		selected,
		error,
		listError,
		message,
		begin,
		refresh,
		choose,
		close,
		confirm,
	};
}
