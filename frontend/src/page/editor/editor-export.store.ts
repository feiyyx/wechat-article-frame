import { ref, onBeforeUnmount, watch } from 'vue';
import type { ArchiveInput } from '../../../../backend/app/lib/archive-document';
import { useEditorDraftStore } from '../../store/editor.store';
import { useImageStore, referencedImages, type ImageKind } from '../../store/image.store';
import { hasImageImports, waitImageImports } from '../../component/editor/image-imports';
import { cleanArticleHtml } from '../../component/editor/sanitize-html';
import { exportCurrentDocument } from '../../request/archive';
import { downloadArchive, archiveDownloadMessage } from '../../component/editor/archive-download';

export function useEditorExport(kind: () => ImageKind) {
	const draft = useEditorDraftStore();
	const images = useImageStore();
	const busy = ref(false);
	const error = ref('');
	const message = ref('');
	let controller: AbortController | undefined;
	let disposed = false;
	let epoch = 0;
	watch(
		() => {
			return [kind(), images[kind()]];
		},
		() => {
			epoch++;
			controller?.abort();
			error.value = '';
			message.value = '';
		},
		{ flush: 'sync' },
	);
	onBeforeUnmount(() => {
		disposed = true;
		epoch++;
		controller?.abort();
	});
	async function download() {
		if (busy.value) {
			return;
		}
		const targetKind = kind();
		const context = images[targetKind];
		const captured = draft.drafts[targetKind];
		const input: ArchiveInput =
			targetKind === 'article'
				? { ...draft.articleSnapshot(), content: captured }
				: {
						formatVersion: 1,
						type: 'template',
						name: draft.titles.template,
						title: '',
						summary: '',
						author: '',
						previewDate: null,
						content: captured,
						styleVersion: 1,
						status: 'draft',
						resources: [],
					};
		input.name = input.name.trim() || (targetKind === 'template' ? '未命名模板' : '未命名文章');
		const current = ++epoch;
		controller = new AbortController();
		const signal = controller.signal;
		busy.value = true;
		error.value = '';
		message.value = '';
		function active() {
			return (
				!disposed &&
				current === epoch &&
				images[targetKind] === context &&
				kind() === targetKind &&
				!signal.aborted
			);
		}
		try {
			do {
				await waitImageImports(context);
				if (!active()) {
					return;
				}
				await images.wait(targetKind, () => {
					return captured;
				});
			} while (hasImageImports(context));
			if (!active()) {
				return;
			}
			input.content = images.normalize(targetKind, captured);
			images.validate(targetKind, input.content);
			input.content = cleanArticleHtml(input.content).html;
			input.resources = referencedImages(input.content, context.resources);
			const result = await exportCurrentDocument(input, signal);
			if (active()) {
				downloadArchive(result);
				message.value = archiveDownloadMessage(result);
			}
		} catch (failure) {
			if (active()) {
				error.value =
					(failure instanceof Error ? failure.message : '文档包导出失败，请重试。') +
					' 当前内容仍保留，未下载不完整文档包。';
			}
		} finally {
			busy.value = false;
		}
	}
	return {
		busy,
		error,
		message,
		download,
	};
}
