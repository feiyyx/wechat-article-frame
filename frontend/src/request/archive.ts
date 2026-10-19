import type { ArchiveInput } from '../../../backend/app/lib/archive-document';
import { archiveMaxBytes } from '../../../backend/app/lib/archive-policy';
import { csrfToken, readResponse, DocumentRequestError } from './document';

export interface ArchiveDownload {
	blob: Blob;
	filename: string;
	images: number;
	externalImages: number;
}

async function requestArchive(
	path: string,
	input?: ArchiveInput,
	externalSignal?: AbortSignal,
): Promise<ArchiveDownload> {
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
	let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
	try {
		if (controller.signal.aborted) {
			throw new Error('aborted');
		}
		const token = input ? await csrfToken(controller.signal) : '';
		const response = await fetch(path, {
			method: input ? 'POST' : 'GET',
			signal: controller.signal,
			cache: 'no-store',
			credentials: 'same-origin',
			headers: {
				Accept: 'application/zip',
				...(input ? { 'Content-Type': 'application/json', 'x-csrf-token': token } : {}),
			},
			...(input ? { body: JSON.stringify(input) } : {}),
		});
		if (!response.ok) {
			await readResponse(response);
			throw new DocumentRequestError('INVALID_RESPONSE', '文档包导出失败，请重试。');
		}
		const invalid = () => {
			return new DocumentRequestError(
				'INVALID_RESPONSE',
				'文档包响应不完整或格式不受支持，未发起下载，请重试。',
			);
		};
		if (
			response.headers.get('Content-Type')?.split(';')[0] !== 'application/zip' ||
			response.headers.get('X-Archive-Format-Version') !== '1'
		) {
			throw invalid();
		}
		function count(header: string) {
			const value = response.headers.get(header);
			if (!value || !/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) {
				throw invalid();
			}
			return Number(value);
		}
		const images = count('X-Archive-Images');
		const externalImages = count('X-Archive-External-Images');
		const encoding = response.headers.get('Content-Encoding');
		const length =
			!encoding || encoding === 'identity' ? response.headers.get('Content-Length') : null;
		if (length && (!/^\d+$/.test(length) || Number(length) > archiveMaxBytes)) {
			throw new DocumentRequestError(
				'ARCHIVE_TOO_LARGE',
				'文档包大小不受支持，请减少图片后重试。',
			);
		}
		const encodedName = /filename\*=UTF-8''([^;]+)/i.exec(
			response.headers.get('Content-Disposition') ?? '',
		)?.[1];
		const filename = encodedName ? decodeURIComponent(encodedName) : '文档包.zip';
		if (
			!filename.endsWith('.zip') ||
			filename.length > 150 ||
			/[\\/:*?"<>|\p{Cc}]/u.test(filename)
		) {
			throw invalid();
		}
		const chunks: Uint8Array<ArrayBuffer>[] = [];
		const signature: number[] = [];
		let size = 0;
		if (!response.body) {
			throw invalid();
		}
		reader = response.body.getReader();
		const cancel = () => {
			void reader?.cancel().catch(() => {
			});
		};
		controller.signal.addEventListener('abort', cancel, { once: true });
		try {
			for (;;) {
				const { value, done } = await reader.read();
				if (controller.signal.aborted) {
					throw new Error('aborted');
				}
				if (done) {
					break;
				}
				size += value.byteLength;
				if (size > archiveMaxBytes) {
					throw new DocumentRequestError(
						'ARCHIVE_TOO_LARGE',
						'文档包超过 128 MiB，请减少图片后重试。',
					);
				}
				chunks.push(new Uint8Array(value));
				for (const byte of value.subarray(0, 4 - signature.length)) {
					signature.push(byte);
				}
			}
		} finally {
			controller.signal.removeEventListener('abort', cancel);
		}
		if (
			size < 4 ||
			(length && size !== Number(length)) ||
			signature.join(',') !== '80,75,3,4'
		) {
			throw invalid();
		}
		const blob = new Blob(chunks, { type: 'application/zip' });
		return {
			blob,
			filename,
			images,
			externalImages,
		};
	} catch (error) {
		if (error instanceof DocumentRequestError) {
			throw error;
		}
		throw new DocumentRequestError(
			'CONNECTION_FAILED',
			controller.signal.aborted
				? '文档包导出已取消或超时，当前内容已保留；可重试或仅下载正文 HTML。'
				: '无法导出文档包，请确认本地服务可用后重试；也可仅下载正文 HTML。',
		);
	} finally {
		await reader?.cancel().catch(() => {
		});
		controller.abort();
		clearTimeout(timer);
		externalSignal?.removeEventListener('abort', abort);
	}
}
export async function exportCurrentDocument(input: ArchiveInput, signal?: AbortSignal) {
	const { archiveInputSchema } = await import('../../../backend/app/lib/archive-document');
	const parsed = archiveInputSchema.safeParse(input);
	if (!parsed.success) {
		throw new DocumentRequestError(
			'INVALID_PARAMETER',
			parsed.error.issues[0]?.message ?? '文档内容不正确，请检查后重试。',
		);
	}
	return requestArchive('/api/archives/export', parsed.data, signal);
}
export async function exportSavedArticle(id: string, deleted: boolean, signal?: AbortSignal) {
	const { articleIdSchema } = await import('../../../backend/app/lib/article-document');
	const parsed = articleIdSchema.safeParse(id);
	if (!parsed.success) {
		throw new DocumentRequestError('INVALID_ID', '文章 ID 不正确。');
	}
	return requestArchive(
		`/api/articles/${parsed.data}/export${deleted ? '?deleted=true' : ''}`,
		undefined,
		signal,
	);
}

export async function exportSavedTemplate(id: string, deleted: boolean, signal?: AbortSignal) {
	const { articleIdSchema } = await import('../../../backend/app/lib/article-document');
	const parsed = articleIdSchema.safeParse(id);
	if (!parsed.success) {
		throw new DocumentRequestError('INVALID_ID', '模板 ID 不正确。');
	}
	return requestArchive(
		`/api/templates/${parsed.data}/export${deleted ? '?deleted=true' : ''}`,
		undefined,
		signal,
	);
}
