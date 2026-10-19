import type { ImportedDocument } from '../../../backend/app/lib/archive-document';
import { archiveMaxBytes } from '../../../backend/app/lib/archive-policy';
import { csrfToken, readResponse, DocumentRequestError } from './document';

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
		const token = await csrfToken(controller.signal);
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
