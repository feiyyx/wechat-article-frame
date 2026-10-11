import type { Context } from 'egg';
import { ApiError } from './api-error';

export function respondApiError(ctx: Context, error: unknown) {
	const known = error instanceof ApiError;
	const candidate =
		error && typeof error === 'object' && 'status' in error ? Number(error.status) : 500;
	const status = known
		? error.status
		: Number.isInteger(candidate) && candidate >= 400 && candidate <= 599
			? candidate
			: 500;
	const messages: Record<number, string> = {
		400: '请求内容不正确，请检查后重试。',
		403: '请求校验失败，请重新尝试。',
		413: '文章请求过大，请缩小正文后重试。',
	};
	ctx.status = status;
	ctx.set('Cache-Control', 'no-store');
	ctx.body = {
		success: false,
		error: {
			code: known ? error.code : status === 500 ? 'INTERNAL_ERROR' : `HTTP_${status}`,
			message: known
				? error.message
				: (messages[status] ?? '服务暂时无法完成请求，请稍后重试。'),
			...(known && error.details ? { details: error.details } : {}),
		},
	};
	if (!known && status >= 500) {
		ctx.logger.error(error);
	}
}
