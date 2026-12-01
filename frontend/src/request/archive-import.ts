import type { ImportedDocument } from '../../../backend/app/lib/archive-document';
import { archiveMaxBytes } from '../../../backend/app/lib/archive-policy';
import { csrfToken, readResponse, DocumentRequestError } from './document';

export type ArchiveImportFailure = 'unconfirmed' | 'invalid-package' | 'retry' | '';

// A corrupt or unsupported package can never succeed by sending the same bytes again,
// while an unconfirmed result may already be a stored document. Both need a different
// primary action than a plain retry of a known failure.
const invalidPackageCodes = new Set([
	'INVALID_ARCHIVE',
	'ARCHIVE_UNSUPPORTED_ZIP',
	'ARCHIVE_INCOMPLETE',
	'ARCHIVE_INVALID_RESOURCE',
	'ARCHIVE_INVALID_REFERENCE',
	'ARCHIVE_INVALID_PATH',
	'INVALID_ARCHIVE_DOCUMENT',
	'INVALID_ARCHIVE_REQUEST',
	'UNSUPPORTED_ARCHIVE_VERSION',
	'ARCHIVE_TOO_LARGE',
]);

export function archiveImportFailureKind(code: string): ArchiveImportFailure {
	if (!code) {
		return '';
	}
	if (invalidPackageCodes.has(code)) {
		return 'invalid-package';
	}
	// The request may have been stored before the answer was lost.
	if (code === 'IMPORT_UNCONFIRMED' || code === 'INVALID_RESPONSE') {
		return 'unconfirmed';
	}
	return 'retry';
}

export async function importDocumentPackage(
	file: File,
	externalSignal?: AbortSignal,
): Promise<ImportedDocument> {
	if (!file.size || file.size > archiveMaxBytes) {
		throw new DocumentRequestError(
			'ARCHIVE_TOO_LARGE',
			'请选择 1 字节～128 MiB 的完整 ZIP 文档包。',
		);
	}
	const controller = new AbortController();
	const abort = () => {
		controller.abort();
	};
	if (externalSignal?.aborted) {
		abort();
	} else {
		externalSignal?.addEventListener('abort', abort, { once: true });
	}
	const timer = setTimeout(abort, 60000);
	try {
		if (controller.signal.aborted) {
			throw new Error('aborted');
		}
		const { importedDocumentSchema } =
			await import('../../../backend/app/lib/archive-document');
		let token: string;
		try {
			token = await csrfToken(controller.signal);
		} catch (error) {
			// Nothing was uploaded yet, so re-sending cannot create a duplicate.
			throw new DocumentRequestError(
				'IMPORT_UNSENT',
				(error instanceof Error ? error.message : '请求校验信息无法读取。') +
				' 导入请求尚未发送，可直接重试。',
			);
		}
		const response = await fetch('/api/archives/import', {
			method: 'POST',
			signal: controller.signal,
			credentials: 'same-origin',
			headers: {
				Accept: 'application/json',
				'Content-Type': 'application/octet-stream',
				'x-csrf-token': token,
			},
			body: file,
		});
		const parsed = importedDocumentSchema.safeParse(await readResponse(response));
		if (
			!parsed.success ||
			parsed.data.revision !== 1 ||
			parsed.data.deletedAt !== null ||
			controller.signal.aborted
		) {
			throw new DocumentRequestError(
				'IMPORT_UNCONFIRMED',
				'导入结果尚未确认，请刷新文章或模板列表核对；再次导入会创建另一个副本。当前编辑内容仍保留。',
			);
		}
		return parsed.data;
	} catch (error) {
		if (error instanceof DocumentRequestError) {
			throw error;
		}
		throw new DocumentRequestError(
			'IMPORT_UNCONFIRMED',
			controller.signal.aborted
				? '导入请求已取消或超时，请刷新文章或模板列表核对结果；再次导入会创建另一个副本。当前编辑内容仍保留。'
				: '连接中断，导入结果尚未确认，请检查服务并刷新文章或模板列表核对后再重试。当前编辑内容仍保留。',
		);
	} finally {
		clearTimeout(timer);
		externalSignal?.removeEventListener('abort', abort);
	}
}
