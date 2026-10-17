import { ref, watch, onBeforeUnmount } from 'vue';
import { useEditorDraftStore } from '../../store/editor.store';
import { useImageStore, referencedImages } from '../../store/image.store';
import { hasImageImports, waitImageImports } from '../../component/editor/image-imports';
import { cleanArticleHtml } from '../../component/editor/sanitize-html';
import { templateFromArticle } from '../../../../backend/app/lib/document-reuse';
import type { TemplateDocument } from '../../../../backend/app/lib/template-document';
import { saveTemplate } from '../../request/template';

export function useSaveArticleTemplate(available: () => boolean) {
	const draft = useEditorDraftStore();
	const images = useImageStore();
	const open = ref(false),
		busy = ref(false),
		name = ref(''),
		error = ref('');
	const created = ref<TemplateDocument | null>(null);
	let disposed = false,
		epoch = 0;
	function begin() {
		if (!available() || busy.value || draft.writing()) {
			return;
		}
		name.value = (draft.titles.article.trim() || '未命名文章').slice(0, 117) + ' 模板';
		error.value = '';
		created.value = null;
		open.value = true;
	}
	function close() {
		if (!busy.value) {
			open.value = false;
		}
	}
	async function confirm() {
		if (!open.value || busy.value || !available() || draft.writing()) {
			return;
		}
		if (!name.value.trim() || name.value.trim().length > 120) {
			error.value = '请输入 1～120 个字符的模板名称。';
			return;
		}
		const context = images.article;
		const captured = draft.drafts.article;
		const input = templateFromArticle(
			{ ...draft.articleSnapshot(), content: captured },
			name.value.trim(),
		);
		const current = epoch;
		const sourceId = draft.articleSaveTarget()?.id;
		busy.value = true;
		error.value = '';
		const active = () => {
			return !disposed && current === epoch && images.article === context && available();
		};
		try {
			do {
				await waitImageImports(context);
				if (!active()) {
					return;
				}
				await images.wait('article', () => {
					return captured;
				});
			} while (hasImageImports(context));
			if (!active()) {
				return;
			}
			input.content = images.normalize('article', captured);
			images.validate('article', input.content);
			input.content = cleanArticleHtml(input.content).html;
			input.resources = referencedImages(input.content, context.resources);
			const result = await saveTemplate(input, null);
			if (result.id === sourceId) {
				throw new Error('模板返回了来源文章 ID，请先到模板列表核对，当前输入已保留。');
			}
			if (active()) {
				created.value = result;
				open.value = false;
			}
		} catch (failure) {
			if (active()) {
				error.value =
					(failure instanceof Error ? failure.message : '另存为模板失败。') +
					' 当前文章仍保留；创建结果不明时，请先查看模板列表，避免重复创建。';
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
			epoch++;
			open.value = false;
			created.value = null;
			error.value = '';
		},
		{ flush: 'sync' },
	);
	onBeforeUnmount(() => {
		disposed = true;
		epoch++;
	});
	return {
		open,
		busy,
		name,
		error,
		created,
		begin,
		close,
		confirm,
	};
}
