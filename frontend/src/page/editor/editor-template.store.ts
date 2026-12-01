import { onBeforeUnmount, type Ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useEditorDraftStore } from '../../store/editor.store';
import { useImageStore } from '../../store/image.store';
import { hasImageImports, waitImageImports } from '../../component/editor/image-imports';
import { readTemplate, saveTemplate, TemplateRequestError } from '../../request/template';
import { classifySaveFailure } from '../../store/save-failure';

export function useTemplatePersistence(options: {
	active: () => boolean;
	loading: Ref<boolean>;
	error: Ref<string>;
	pending: Ref<boolean>;
	checkpoint: () => Promise<boolean>;
}) {
	const route = useRoute();
	const router = useRouter();
	const draft = useEditorDraftStore();
	const images = useImageStore();
	let controller: AbortController | undefined;
	let epoch = 0;
	let disposed = false;
	function cancelRead() {
		controller?.abort();
		epoch++;
	}
	async function load(force = false) {
		cancelRead();
		const current = epoch;
		if (
			route.query.draftId !== undefined ||
			(route.query.new !== undefined && route.query.new !== 'true')
		) {
			options.error.value = '模板链接不正确，请使用模板编辑链接。当前内容已保留。';
			return;
		}
		const id = route.query.id;
		const createNew = route.query.new === 'true';
		if (
			(createNew && id !== undefined) ||
			(id !== undefined && (typeof id !== 'string' || !id))
		) {
			options.error.value = '模板链接中的 ID 或新建参数不正确，当前内容已保留。';
			return;
		}
		if (!createNew && id === undefined) {
			if (draft.template.document) {
				await router.replace({
					path: '/editor',
					query: { kind: 'template', id: draft.template.document.id },
				});
			}
			return;
		}
		if (
			!force &&
			!createNew &&
			draft.template.document?.id === id &&
			!draft.template.conflicted &&
			!draft.template.deleted
		) {
			return;
		}
		if (draft.template.saving) {
			options.error.value = '模板正在保存，请稍后重试打开。当前输入已保留。';
			return;
		}
		if (!force && draft.hasUnsavedEditing('template')) {
			options.pending.value = true;
			return;
		}
		if (createNew) {
			if (!force && !(await options.checkpoint())) {
				return;
			}
			draft.newTemplate();
			await router.replace({ path: '/editor', query: { kind: 'template' } });
			return;
		}
		if (typeof id !== 'string') {
			return;
		}
		options.loading.value = true;
		const before = draft.templateEditingFingerprint();
		controller = new AbortController();
		try {
			const document = await readTemplate(id, controller.signal);
			if (!disposed && current === epoch && options.active()) {
				if (before !== draft.templateEditingFingerprint()) {
					options.error.value =
						'读取期间有新输入，未替换当前模板。请保留备份后重新打开。';
					return;
				}
				draft.openTemplate(document);
			}
		} catch (error) {
			if (!disposed && current === epoch && options.active()) {
				options.error.value =
					(error instanceof Error ? error.message : '模板无法打开。') +
					' 当前编辑内容未被覆盖。';
			}
		} finally {
			if (current === epoch) {
				options.loading.value = false;
			}
		}
	}
	async function save() {
		if (
			!options.active() ||
			draft.writing() ||
			options.loading.value ||
			options.pending.value ||
			options.error.value ||
			draft.template.conflicted ||
			draft.template.deleted
		) {
			return;
		}
		const generation = draft.template.generation;
		const context = images.template;
		const current = draft.template;
		current.saving = true;
		current.message = '';
		current.failure = '';
		try {
			do {
				await waitImageImports(context);
				await images.wait('template', () => {
					return draft.drafts.template;
				});
			} while (hasImageImports(context));
			if (
				disposed ||
				!options.active() ||
				images.template !== context ||
				generation !== draft.template.generation
			) {
				return;
			}
			draft.update('template', images.normalize('template', draft.drafts.template));
			images.validate('template', draft.drafts.template);
			const sent = draft.templateSnapshot();
			const saved = await saveTemplate(sent, current.document);
			if (
				draft.acceptTemplateSave(saved, sent, generation) &&
				!disposed &&
				options.active()
			) {
				await router.replace({
					path: '/editor',
					query: { kind: 'template', id: saved.id },
				});
			}
		} catch (error) {
			if (draft.template.generation === generation) {
				current.failed = true;
				current.failure = classifySaveFailure(error);
				if (
					error instanceof TemplateRequestError &&
					['TEMPLATE_CONFLICT', 'TEMPLATE_DELETED', 'TEMPLATE_NOT_FOUND'].includes(
						error.code,
					)
				) {
					current.conflicted = true;
					current.deleted = error.code === 'TEMPLATE_DELETED';
				}
				current.message =
					(error instanceof Error ? error.message : '模板保存失败，当前内容已保留。') +
					(current.conflicted ? ' 请下载备份，再重新读取核对。' : '');
			}
		} finally {
			current.saving = false;
		}
	}
	onBeforeUnmount(() => {
		disposed = true;
		cancelRead();
	});
	return { load, cancelRead, save };
}
