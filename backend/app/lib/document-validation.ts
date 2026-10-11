import type { Context } from 'egg';
import { z } from 'zod';
import { articleQuerySchema } from './article-document';
import { ApiError } from './api-error';

export function validateDocument<Value>(
	schema: z.ZodType<Value>,
	value: unknown,
	label = '文章',
): Value {
	const result = schema.safeParse(value);
	if (!result.success) {
		throw new ApiError(
			400,
			'INVALID_PARAMETER',
			`${label}参数不正确，请检查名称、预览信息和文档版本。`,
			result.error.issues.map((issue) => {
				return { field: issue.path.join('.'), message: issue.message };
			}),
		);
	}
	return result.data;
}
export function documentDeletedQuery(ctx: Pick<Context, 'query' | 'querystring'>, label = '文章') {
	if (new URLSearchParams(ctx.querystring).getAll('deleted').length > 1) {
		throw new ApiError(400, 'INVALID_PARAMETER', `${label}列表范围不能重复指定。`);
	}
	return validateDocument(articleQuerySchema, ctx.query, label).deleted === 'true';
}
