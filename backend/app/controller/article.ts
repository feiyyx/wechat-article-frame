import { Controller } from 'egg';
import {
	articleIdSchema,
	articleInputSchema,
	articleUpdateSchema,
	articleRenameSchema,
	articleRevisionSchema,
} from '../lib/article-document';
import { validateDocument as validate, documentDeletedQuery } from '../lib/document-validation';
import { articleDraftQuerySchema } from '../lib/article-read';

export default class ArticleController extends Controller {
	private deletedQuery() {
		return documentDeletedQuery(this.ctx);
	}
	async list() {
		const data = await this.ctx.business.article.list(this.deletedQuery());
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
		const data = await this.ctx.business.article.read(id, this.deletedQuery());
		const draftState = await this.ctx.business.draft.forArticle(id);
		this.ctx.body = { success: true, data, draftState };
	}
	async drafts() {
		const id = validate(articleIdSchema, this.ctx.params.id);
		validate(articleDraftQuerySchema, this.ctx.query);
		const data = await this.ctx.business.draft.forArticle(id);
		this.ctx.body = { success: true, data };
	}
	async duplicate() {
		const id = validate(articleIdSchema, this.ctx.params.id);
		const { revision } = validate(articleRevisionSchema, this.ctx.request.body);
		const data = await this.ctx.business.article.duplicate(id, revision);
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
		const id = validate(articleIdSchema, this.ctx.params.id);
		const { revision } = validate(articleRevisionSchema, this.ctx.request.body);
		const data = await this.ctx.business.article.setDeleted(id, revision, deleted);
		this.ctx.body = { success: true, data };
	}
	async update() {
		const id = validate(articleIdSchema, this.ctx.params.id);
		const { revision, ...input } = validate(articleUpdateSchema, this.ctx.request.body);
		const data = await this.ctx.business.article.update(id, input, revision);
		this.ctx.body = { success: true, data };
	}
}
