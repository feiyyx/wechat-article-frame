import {
	computed,
	ref,
	markRaw,
	onBeforeUnmount,
} from 'vue';
import { archiveMaxBytes } from '../../../../backend/app/lib/archive-policy';
import type { ImportedDocument } from '../../../../backend/app/lib/archive-document';
import { archiveImportFailureKind, importDocumentPackage } from '../../request/archive-import';
import { DocumentRequestError } from '../../request/document';

export function useArchiveImport(
	onSuccess: (document: ImportedDocument) => Promise<void>,
	options: { review: () => void | Promise<void> },
) {
	const pending = ref<File | null>(null);
	const busy = ref(false);
	const error = ref('');
	const errorCode = ref('');
	// Re-sending an unconfirmed import creates a second copy, so it needs an explicit
	// second decision instead of a single click on the primary action.
	const armed = ref(false);
	const message = ref('');
	const errorKind = computed(() => {
		return archiveImportFailureKind(errorCode.value);
	});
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
		errorCode.value = '';
		armed.value = false;
		if (!file.size || file.size > archiveMaxBytes) {
			error.value = '请选择 1 字节～128 MiB 的完整 ZIP 文档包。';
			errorCode.value = 'ARCHIVE_TOO_LARGE';
			pending.value = null;
			return;
		}
		pending.value = markRaw(file);
	}
	function cancel() {
		if (!busy.value) {
			pending.value = null;
			error.value = '';
			errorCode.value = '';
			armed.value = false;
		}
	}
	function armResend() {
		if (!busy.value) {
			armed.value = true;
		}
	}
	function review() {
		if (busy.value) {
			return;
		}
		cancel();
		void options.review();
	}
	async function confirm() {
		const file = pending.value;
		if (!file || busy.value) {
			return;
		}
		// An unknown result must be checked in the list first; a second copy is created
		// only after the author explicitly asks for it.
		if (errorKind.value === 'unconfirmed' && !armed.value) {
			return;
		}
		busy.value = true;
		error.value = '';
		errorCode.value = '';
		controller = new AbortController();
		try {
			const saved = await importDocumentPackage(file, controller.signal);
			if (disposed) {
				return;
			}
			pending.value = null;
			armed.value = false;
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
				errorCode.value = failure instanceof DocumentRequestError ? failure.code : '';
				armed.value = false;
			}
		} finally {
			busy.value = false;
		}
	}
	return {
		pending,
		busy,
		error,
		errorKind,
		armed,
		message,
		select,
		cancel,
		confirm,
		armResend,
		review,
	};
}
