import type {
	ArticleDocument,
	ArticleInput,
	ArticleList,
	ArticleMetadata,
} from '../../../backend/app/lib/article-document';
import type { z } from 'zod';

export class ArticleRequestError extends Error {
	constructor(
		readonly code: string,
		message: string,
	) {
		super(message);
	}
}

async function responseData(response: Response): Promise<unknown> {
	let body: unknown;
	try {
		body = await response.json();
	} catch {
		throw new ArticleRequestError('INVALID_RESPONSE', '服务响应无法读取，请保留草稿并重试。');
	}
	if (body && typeof body === 'object' && 'success' in body) {
		if (response.ok && body.success === true && 'data' in body) {
			return body.data;
		}
		if (
			body.success === false &&
			'error' in body &&
			body.error &&
			typeof body.error === 'object' &&
			'code' in body.error &&
			typeof body.error.code === 'string' &&
			'message' in body.error &&
			typeof body.error.message === 'string'
		) {
			throw new ArticleRequestError(body.error.code, body.error.message);
		}
	}
	throw new ArticleRequestError('INVALID_RESPONSE', '服务响应格式不正确，请保留草稿并重试。');
}

async function requestArticle<T>(
	operation: (signal: AbortSignal) => Promise<unknown>,
	schema: z.ZodType<T>,
	externalSignal?: AbortSignal,
): Promise<T> {
	const controller = new AbortController();
	const abort = () => {
		controller.abort();
	};
	if (externalSignal?.aborted) {
		abort();
	} else {
		externalSignal?.addEventListener('abort', abort, { once: true });
	}
	const timer = setTimeout(() => {
		controller.abort();
	}, 15000);
	try {
		const result = schema.safeParse(await operation(controller.signal));
		if (!result.success) {
			throw new ArticleRequestError(
				'INVALID_RESPONSE',
				'服务返回的文章格式不受支持，当前草稿已保留。',
			);
		}
		return result.data;
	} catch (error) {
		if (error instanceof ArticleRequestError) {
			throw error;
		}
		throw new ArticleRequestError(
			'CONNECTION_FAILED',
			controller.signal.aborted
				? '文章请求超时，请保留草稿并重试；若刚刚新建文章，请先确认是否已经保存。'
				: '无法连接本地服务，请确认服务已启动后重试。当前草稿已保留。',
		);
	} finally {
		clearTimeout(timer);
		externalSignal?.removeEventListener('abort', abort);
	}
}

async function writeArticle(path: string, method: string, body: unknown, signal: AbortSignal) {
	const session = await responseData(
		await fetch('/api/csrf-token', {
			signal,
			cache: 'no-store',
			credentials: 'same-origin',
			headers: { Accept: 'application/json' },
		}),
	);
	if (
		!session ||
		typeof session !== 'object' ||
		!('token' in session) ||
		typeof session.token !== 'string' ||
		!session.token
	) {
		throw new ArticleRequestError('INVALID_RESPONSE', '请求校验信息无法读取，请重试。');
	}
	return responseData(
		await fetch(path, {
			method,
			signal,
			credentials: 'same-origin',
			headers: {
				'Content-Type': 'application/json',
				Accept: 'application/json',
				'x-csrf-token': session.token,
			},
			body: JSON.stringify(body),
		}),
	);
}

export async function listArticles(signal?: AbortSignal, deleted = false): Promise<ArticleList> {
	const { articleListSchema } = await import('../../../backend/app/lib/article-document');
	return requestArticle(
		async (signal) => {
			return responseData(
				await fetch(deleted ? '/api/articles?deleted=true' : '/api/articles', {
					signal,
					cache: 'no-store',
					credentials: 'same-origin',
					headers: { Accept: 'application/json' },
				}),
			);
		},
		articleListSchema,
		signal,
	);
}

export async function renameArticle(
	document: ArticleMetadata,
	name: string,
): Promise<ArticleMetadata> {
	const { articleRenameSchema, articleMetadataSchema, articleIdSchema } =
		await import('../../../backend/app/lib/article-document');
	const parsed = articleRenameSchema.safeParse({ name, revision: document.revision });
	const id = articleIdSchema.safeParse(document.id);
	if (!parsed.success || !id.success) {
		throw new ArticleRequestError(
			'INVALID_PARAMETER',
			!parsed.success
				? (parsed.error.issues[0]?.message ?? '请检查文章名称。')
				: '文章 ID 不正确。',
		);
	}
	const renamed = await requestArticle(async (signal) => {
		return writeArticle(`/api/articles/${id.data}/name`, 'PATCH', parsed.data, signal);
	}, articleMetadataSchema);
	if (
		renamed.id !== id.data ||
		renamed.revision !== document.revision + 1 ||
		renamed.name !== parsed.data.name ||
		renamed.deletedAt !== null
	) {
		throw new ArticleRequestError(
			'INVALID_RESPONSE',
			'重命名结果与请求不一致，请刷新列表确认。当前草稿已保留。',
		);
	}
	return renamed;
}

export async function readArticle(
	id: string,
	signal?: AbortSignal,
	deleted = false,
): Promise<ArticleDocument> {
	const { articleIdSchema, articleDocumentSchema } =
		await import('../../../backend/app/lib/article-document');
	const parsed = articleIdSchema.safeParse(id);
	if (!parsed.success) {
		throw new ArticleRequestError('INVALID_ID', '文章链接中的 ID 不正确，请检查链接。');
	}
	const document = await requestArticle(
		async (signal) => {
			return responseData(
				await fetch(`/api/articles/${parsed.data}${deleted ? '?deleted=true' : ''}`, {
					signal,
					cache: 'no-store',
					credentials: 'same-origin',
					headers: { Accept: 'application/json' },
				}),
			);
		},
		articleDocumentSchema,
		signal,
	);
	if (document.id !== parsed.data || Boolean(document.deletedAt) !== deleted) {
		throw new ArticleRequestError(
			'INVALID_RESPONSE',
			'服务返回的文章与请求不一致，当前草稿已保留。',
		);
	}
	return document;
}

export async function saveArticle(
	input: ArticleInput,
	document: Pick<ArticleDocument, 'id' | 'revision'> | null,
): Promise<ArticleDocument> {
	const { articleInputSchema, articleDocumentSchema } =
		await import('../../../backend/app/lib/article-document');
	const parsed = articleInputSchema.safeParse(input);
	if (!parsed.success) {
		throw new ArticleRequestError(
			'INVALID_PARAMETER',
			parsed.error.issues[0]?.message ?? '请检查文章内容。',
		);
	}
	const saved = await requestArticle(async (signal) => {
		return writeArticle(
			document ? `/api/articles/${document.id}` : '/api/articles',
			document ? 'PUT' : 'POST',
			document ? { ...parsed.data, revision: document.revision } : parsed.data,
			signal,
		);
	}, articleDocumentSchema);
	if (
		(document && (saved.id !== document.id || saved.revision !== document.revision + 1)) ||
		(!document && saved.revision !== 1) ||
		saved.deletedAt !== null
	) {
		throw new ArticleRequestError(
			'INVALID_RESPONSE',
			'服务返回的保存结果与请求不一致，当前草稿已保留。',
		);
	}
	return saved;
}

export async function duplicateArticle(document: ArticleMetadata): Promise<ArticleDocument> {
	const { articleRevisionSchema, articleDocumentSchema, articleIdSchema } =
		await import('../../../backend/app/lib/article-document');
	const body = articleRevisionSchema.parse({ revision: document.revision });
	const id = articleIdSchema.parse(document.id);
	const copy = await requestArticle(async (signal) => {
		return writeArticle(`/api/articles/${id}/duplicate`, 'POST', body, signal);
	}, articleDocumentSchema);
	if (copy.id === id || copy.revision !== 1 || copy.deletedAt !== null) {
		throw new ArticleRequestError(
			'INVALID_RESPONSE',
			'副本结果无法确认，请刷新列表检查；原文章未被覆盖。',
		);
	}
	return copy;
}

export async function changeArticleDeletion(
	document: ArticleMetadata,
	deleted: boolean,
): Promise<ArticleMetadata> {
	const { articleRevisionSchema, articleMetadataSchema, articleIdSchema } =
		await import('../../../backend/app/lib/article-document');
	const body = articleRevisionSchema.parse({ revision: document.revision });
	const id = articleIdSchema.parse(document.id);
	const result = await requestArticle(async (signal) => {
		return writeArticle(
			`/api/articles/${id}${deleted ? '' : '/restore'}`,
			deleted ? 'DELETE' : 'POST',
			body,
			signal,
		);
	}, articleMetadataSchema);
	const expectedRevision = document.revision + (Boolean(document.deletedAt) === deleted ? 0 : 1);
	if (
		result.id !== id ||
		result.revision !== expectedRevision ||
		Boolean(result.deletedAt) !== deleted
	) {
		throw new ArticleRequestError(
			'INVALID_RESPONSE',
			'删除或恢复结果无法确认，请刷新列表检查。当前编辑内容已保留。',
		);
	}
	return result;
}
