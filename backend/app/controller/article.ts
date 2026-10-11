import { Controller } from 'egg';
import { z } from 'zod';
import {
	articleIdSchema,
	articleInputSchema,
	articleUpdateSchema,
	articleRenameSchema,
} from '../lib/article-document';
import { ApiError } from '../lib/api-error';

function validate<T>(schema: z.ZodType<T>, value: unknown): T {
	const result = schema.safeParse(value);
	if (!result.success) {
		throw new ApiError(
			400,
			'INVALID_PARAMETER',
			'文章参数不正确，请检查名称、预览信息和文档版本。',
			result.error.issues.map((issue) => {
				return { field: issue.path.join('.'), message: issue.message };
			}),
		);
	}
	return result.data;
}

export default class ArticleController extends Controller {
	async list() {
		const data = await this.ctx.business.article.list();
		this.ctx.body = { success: true, data };
	}
	async rename() {
		const id = validate(articleIdSchema, this.ctx.params.id);
		const { name, revision } = validate(articleRenameSchema, this.ctx.request.body);
		const data = await this.ctx.business.article.rename(id, name, revision);
		this.ctx.body = { success: true, data };
	}
	async token() {
		this.ctx.body = { success: true, data: { token: this.ctx.csrf } };
	}
	async create() {
		const input = validate(articleInputSchema, this.ctx.request.body);
		const data = await this.ctx.business.article.create(input);
		this.ctx.status = 201;
		this.ctx.body = { success: true, data };
	}
	async read() {
		const id = validate(articleIdSchema, this.ctx.params.id);
		const data = await this.ctx.business.article.read(id);
		this.ctx.body = { success: true, data };
	}
	async update() {
		const id = validate(articleIdSchema, this.ctx.params.id);
		const { revision, ...input } = validate(articleUpdateSchema, this.ctx.request.body);
		const data = await this.ctx.business.article.update(id, input, revision);
		this.ctx.body = { success: true, data };
	}
}
