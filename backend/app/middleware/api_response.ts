import type { Context } from 'egg';
import { ApiError } from '../lib/api-error';

export default () => {
	return async (ctx: Context, next: () => Promise<void>) => {
		if (ctx.path !== '/api' && !ctx.path.startsWith('/api/')) {
			return next();
		}
		ctx.set('Cache-Control', 'no-store');
		try {
			await next();
			if (ctx.status === 404 && !ctx.body) {
				throw new ApiError(404, 'NOT_FOUND', '接口不存在。');
			}
		} catch (error) {
			const known = error instanceof ApiError;
			ctx.status = known ? error.status : 500;
			ctx.body = {
				success: false,
				error: {
					code: known ? error.code : 'INTERNAL_ERROR',
					message: known ? error.message : '服务暂时无法完成请求，请稍后重试。',
					...(known && error.details ? { details: error.details } : {}),
				},
			};
			if (!known) {
				ctx.logger.error(error);
			}
		}
	};
};
