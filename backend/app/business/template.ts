import { Service } from 'egg';
import { randomUUID } from 'node:crypto';
import { persistentArticleContent } from '../lib/article-content';
import type { TemplateInput } from '../lib/template-document';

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
	async read(id: string) {
		const document = await this.service.template.read(id);
		return {
			...document,
			content: persistentArticleContent(document.content, document.resources),
		};
	}
	async update(id: string, input: TemplateInput, revision: number) {
		return this.service.template.update(id, input, revision, async (content, resources) => {
			await this.service.image.validate(resources);
			return persistentArticleContent(content, resources);
		});
	}
}
