import type { z } from 'zod';

export class DocumentRequestError extends Error {
	constructor(
		readonly code: string,
		message: string,
	) {
		super(message);
	}
}

export async function readResponse(response: Pick<Response, 'ok' | 'json'>): Promise<unknown> {
	let body: unknown;
	try {
		body = await response.json();
	} catch {
		throw new DocumentRequestError('INVALID_RESPONSE', '服务响应无法读取，请保留草稿并重试。');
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
			throw new DocumentRequestError(body.error.code, body.error.message);
		}
	}
	throw new DocumentRequestError('INVALID_RESPONSE', '服务响应格式不正确，请保留草稿并重试。');
}

export async function requestDocument<T>(
	operation: (signal: AbortSignal) => Promise<unknown>,
	schema: z.ZodType<T>,
	externalSignal?: AbortSignal,
	label = '文章',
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
			throw new DocumentRequestError(
				'INVALID_RESPONSE',
				`服务返回的${label}格式不受支持，当前编辑内容已保留。`,
			);
		}
		return result.data;
	} catch (error) {
		if (error instanceof DocumentRequestError) {
			throw error;
		}
		throw new DocumentRequestError(
			'CONNECTION_FAILED',
			controller.signal.aborted
				? `服务器${label}请求超时，当前内容已保留；新建结果可能尚未返回，请先核对是否已经保存。`
				: '无法连接本地服务，请确认服务已启动后重试。当前草稿已保留。',
		);
	} finally {
		clearTimeout(timer);
		externalSignal?.removeEventListener('abort', abort);
	}
}

export async function csrfToken(signal: AbortSignal): Promise<string> {
	const session = await readResponse(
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
		throw new DocumentRequestError('INVALID_RESPONSE', '请求校验信息无法读取，请重试。');
	}
	return session.token;
}
export async function writeDocument(
	path: string,
	method: string,
	body: unknown,
	signal: AbortSignal,
) {
	const token = await csrfToken(signal);
	return readResponse(
		await fetch(path, {
			method,
			signal,
			credentials: 'same-origin',
			headers: {
				'Content-Type': 'application/json',
				Accept: 'application/json',
				'x-csrf-token': token,
			},
			body: JSON.stringify(body),
		}),
	);
}
