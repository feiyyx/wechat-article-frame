import { Controller } from 'egg';
import { articleIdSchema, articleQuerySchema } from '../lib/article-document';
import { templateInputSchema, templateUpdateSchema } from '../lib/template-document';
import { validateDocument } from '../lib/document-validation';

export default class TemplateController extends Controller {
	async create() {
		const input = validateDocument(templateInputSchema, this.ctx.request.body, '模板');
		const data = await this.ctx.business.template.create(input);
		this.ctx.status = 201;
		this.ctx.body = { success: true, data };
	}
	async read() {
		const id = validateDocument(articleIdSchema, this.ctx.params.id, '模板');
		// C20 exposes normal editing only; deleted templates are handled by C21.
		validateDocument(
			articleQuerySchema.omit({ deleted: true }).strict(),
			this.ctx.query,
			'模板',
		);
		const data = await this.ctx.business.template.read(id);
		this.ctx.body = { success: true, data };
	}
	async update() {
		const id = validateDocument(articleIdSchema, this.ctx.params.id, '模板');
		const { revision, ...input } = validateDocument(
			templateUpdateSchema,
			this.ctx.request.body,
			'模板',
		);
		const data = await this.ctx.business.template.update(id, input, revision);
		this.ctx.body = { success: true, data };
	}
}
