import { Controller } from 'egg';
import { articleIdSchema, articleRevisionSchema } from '../lib/article-document';
import { draftInputSchema, draftUpdateSchema } from '../lib/draft-document';
import { validateDocument as validate, documentDeletedQuery } from '../lib/document-validation';

export default class DraftController extends Controller {
	async create() {
		const input = validate(draftInputSchema, this.ctx.request.body, '草稿');
		const data = await this.ctx.business.draft.create(input);
		this.ctx.status = 201;
		this.ctx.body = { success: true, data };
	}
	async read() {
		const id = validate(articleIdSchema, this.ctx.params.id, '草稿');
		const data = await this.ctx.business.draft.read(id, documentDeletedQuery(this.ctx, '草稿'));
		this.ctx.body = { success: true, data };
	}
	async list() {
		const data = await this.ctx.business.draft.list(documentDeletedQuery(this.ctx, '草稿'));
		this.ctx.body = { success: true, data };
	}
	async update() {
		const id = validate(articleIdSchema, this.ctx.params.id, '草稿');
		const { revision, ...input } = validate(draftUpdateSchema, this.ctx.request.body, '草稿');
		const data = await this.ctx.business.draft.update(id, input, revision);
		this.ctx.body = { success: true, data };
	}
	async overwrite() {
		const id = validate(articleIdSchema, this.ctx.params.id, '草稿');
		const { revision, ...input } = validate(draftUpdateSchema, this.ctx.request.body, '草稿');
		const data = await this.ctx.business.draft.overwrite(id, input, revision);
		this.ctx.body = { success: true, data };
	}
	async delete() {
		await this.setDeleted(true);
	}
	async restore() {
		await this.setDeleted(false);
	}
	private async setDeleted(deleted: boolean) {
		const id = validate(articleIdSchema, this.ctx.params.id, '草稿');
		const { revision } = validate(articleRevisionSchema, this.ctx.request.body, '草稿');
		const data = await this.ctx.business.draft.setDeleted(id, revision, deleted);
		this.ctx.body = { success: true, data };
	}
}
