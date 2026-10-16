import { Service } from 'egg';
import { randomUUID } from 'node:crypto';
import { persistentArticleContent } from '../lib/article-content';
import type { TemplateInput } from '../lib/template-document';
import { templateMetadata } from '../lib/template-fields';

export default class TemplateBusiness extends Service {
	async create(input: TemplateInput) {
		await this.service.image.validate(input.resources);
		const now = new Date().toISOString();
		return this.service.template.create({
			...input,
			content: persistentArticleContent(input.content, input.resources),
			id: randomUUID(),
			deletedAt: null,
			createdAt: now,
			updatedAt: now,
			revision: 1,
		});
	}
	async read(id: string, deleted = false) {
		const document = await this.service.template.read(id, deleted);
		return {
			...document,
			content: persistentArticleContent(document.content, document.resources),
		};
	}
	async list(deleted = false) {
		return this.service.template.list(deleted);
	}
	async rename(id: string, name: string, revision: number) {
		return templateMetadata(await this.service.template.rename(id, name, revision));
	}
	async duplicate(id: string, revision: number) {
		return this.service.template.duplicate(id, revision, async (content, resources) => {
			await this.service.image.validate(resources);
			return persistentArticleContent(content, resources);
		});
	}
	async setDeleted(id: string, revision: number, deleted: boolean) {
		return templateMetadata(await this.service.template.setDeleted(id, revision, deleted));
	}
	async update(id: string, input: TemplateInput, revision: number) {
		return this.service.template.update(id, input, revision, async (content, resources) => {
			await this.service.image.validate(resources);
			return persistentArticleContent(content, resources);
		});
	}
}
