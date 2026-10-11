import type { Context } from 'egg';
import { ApiError } from '../lib/api-error';
import { respondApiError } from '../lib/api-response-error';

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
			respondApiError(ctx, error);
		}
	};
};
