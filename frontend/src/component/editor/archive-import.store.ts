import { ref, markRaw, onBeforeUnmount } from 'vue';
import { archiveMaxBytes } from '../../../../backend/app/lib/archive-policy';
import type { ImportedDocument } from '../../../../backend/app/lib/archive-document';
import { importDocumentPackage } from '../../request/archive-import';

export function useArchiveImport(onSuccess: (document: ImportedDocument) => Promise<void>) {
	const pending = ref<File | null>(null);
	const busy = ref(false);
	const error = ref('');
	const message = ref('');
	let disposed = false;
	let controller: AbortController | undefined;
	onBeforeUnmount(() => {
		disposed = true;
		controller?.abort();
	});
	function select(file: File | undefined) {
		if (busy.value || !file) {
			return;
		}
		message.value = '';
		error.value = '';
		if (!file.size || file.size > archiveMaxBytes) {
			error.value = '请选择 1 字节～128 MiB 的完整 ZIP 文档包。';
			pending.value = null;
			return;
		}
		pending.value = markRaw(file);
	}
	function cancel() {
		if (!busy.value) {
			pending.value = null;
			error.value = '';
		}
	}
	async function confirm() {
		const file = pending.value;
		if (!file || busy.value) {
			return;
		}
		busy.value = true;
		error.value = '';
		controller = new AbortController();
		try {
			const saved = await importDocumentPackage(file, controller.signal);
			if (disposed) {
				return;
			}
			pending.value = null;
			message.value = `已导入新${saved.type === 'template' ? '模板' : '文章'}“${saved.name}”。可在列表预览或打开继续编辑；当前编辑内容仍保留。`;
			try {
				await onSuccess(saved);
			} catch {
				if (!disposed) {
					error.value =
						'文档已成功导入，但列表或预览未能刷新，请手动刷新文章或模板列表。';
				}
			}
		} catch (failure) {
			if (!disposed) {
				error.value =
					failure instanceof Error
						? failure.message
						: '导入失败，请选择完整的文档包后重试。';
			}
		} finally {
			busy.value = false;
		}
	}
	return {
		pending,
		busy,
		error,
		message,
		select,
		cancel,
		confirm,
	};
}
