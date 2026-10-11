import type { ArticleDocument, ArticleInput } from '../../../backend/app/lib/article-document';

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

async function requestArticle(
	operation: (signal: AbortSignal) => Promise<unknown>,
	externalSignal?: AbortSignal,
): Promise<ArticleDocument> {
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
		const { articleDocumentSchema } = await import('../../../backend/app/lib/article-document');
		const result = articleDocumentSchema.safeParse(await operation(controller.signal));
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

export async function readArticle(id: string, signal?: AbortSignal): Promise<ArticleDocument> {
	const { articleIdSchema } = await import('../../../backend/app/lib/article-document');
	const parsed = articleIdSchema.safeParse(id);
	if (!parsed.success) {
		throw new ArticleRequestError('INVALID_ID', '文章链接中的 ID 不正确，请检查链接。');
	}
	const document = await requestArticle(async (signal) => {
		return responseData(
			await fetch(`/api/articles/${parsed.data}`, {
				signal,
				cache: 'no-store',
				credentials: 'same-origin',
				headers: { Accept: 'application/json' },
			}),
		);
	}, signal);
	if (document.id !== parsed.data) {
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
	const { articleInputSchema } = await import('../../../backend/app/lib/article-document');
	const parsed = articleInputSchema.safeParse(input);
	if (!parsed.success) {
		throw new ArticleRequestError(
			'INVALID_PARAMETER',
			parsed.error.issues[0]?.message ?? '请检查文章内容。',
		);
	}
	const saved = await requestArticle(async (signal) => {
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
			await fetch(document ? `/api/articles/${document.id}` : '/api/articles', {
				method: document ? 'PUT' : 'POST',
				signal,
				credentials: 'same-origin',
				headers: {
					'Content-Type': 'application/json',
					Accept: 'application/json',
					'x-csrf-token': session.token,
				},
				body: JSON.stringify(
					document ? { ...parsed.data, revision: document.revision } : parsed.data,
				),
			}),
		);
	});
	if (
		(document && (saved.id !== document.id || saved.revision !== document.revision + 1)) ||
		(!document && saved.revision !== 1)
	) {
		throw new ArticleRequestError(
			'INVALID_RESPONSE',
			'服务返回的保存结果与请求不一致，当前草稿已保留。',
		);
	}
	return saved;
}
