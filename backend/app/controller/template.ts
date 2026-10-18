import { Controller } from 'egg';
import { ApiError } from '../lib/api-error';
import { articleIdSchema, articleRevisionSchema } from '../lib/article-document';
import {
	templateInputSchema,
	templateUpdateSchema,
	templateRenameSchema,
	templateArticleSchema,
	templateApplicationQuerySchema,
} from '../lib/template-document';
import { validateDocument, documentDeletedQuery } from '../lib/document-validation';

export default class TemplateController extends Controller {
	async application() {
		if (new URLSearchParams(this.ctx.querystring).getAll('revision').length !== 1) {
			throw new ApiError(400, 'INVALID_PARAMETER', '请指定唯一的模板修订。');
		}
		const id = validateDocument(articleIdSchema, this.ctx.params.id, '模板');
		const { revision } = validateDocument(
			templateApplicationQuerySchema,
			this.ctx.query,
			'模板',
		);
		const data = await this.ctx.business.template.application(id, revision);
		this.ctx.set('Cache-Control', 'no-store');
		this.ctx.body = { success: true, data };
	}

	async createArticle() {
		const id = validateDocument(articleIdSchema, this.ctx.params.id, '模板');
		const { name, revision } = validateDocument(
			templateArticleSchema,
			this.ctx.request.body,
			'模板',
		);
		const data = await this.ctx.business.template.createArticle(id, revision, name);
		this.ctx.status = 201;
		this.ctx.body = { success: true, data };
	}
	async list() {
		const data = await this.ctx.business.template.list(documentDeletedQuery(this.ctx, '模板'));
		this.ctx.body = { success: true, data };
	}
	async rename() {
		const id = validateDocument(articleIdSchema, this.ctx.params.id, '模板');
		const { name, revision } = validateDocument(
			templateRenameSchema,
			this.ctx.request.body,
			'模板',
		);
		const data = await this.ctx.business.template.rename(id, name, revision);
		this.ctx.body = { success: true, data };
	}
	async duplicate() {
		const id = validateDocument(articleIdSchema, this.ctx.params.id, '模板');
		const { revision } = validateDocument(articleRevisionSchema, this.ctx.request.body, '模板');
		const data = await this.ctx.business.template.duplicate(id, revision);
		this.ctx.status = 201;
		this.ctx.body = { success: true, data };
	}
	async delete() {
		await this.setDeleted(true);
	}
	async restore() {
		await this.setDeleted(false);
	}
	private async setDeleted(deleted: boolean) {
		const id = validateDocument(articleIdSchema, this.ctx.params.id, '模板');
		const { revision } = validateDocument(articleRevisionSchema, this.ctx.request.body, '模板');
		const data = await this.ctx.business.template.setDeleted(id, revision, deleted);
		this.ctx.body = { success: true, data };
	}
	async create() {
		const input = validateDocument(templateInputSchema, this.ctx.request.body, '模板');
		const data = await this.ctx.business.template.create(input);
		this.ctx.status = 201;
		this.ctx.body = { success: true, data };
	}
	async read() {
		const id = validateDocument(articleIdSchema, this.ctx.params.id, '模板');
		const data = await this.ctx.business.template.read(
			id,
			documentDeletedQuery(this.ctx, '模板'),
		);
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
