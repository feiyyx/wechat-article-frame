import type { DeliveryInput, Delivery } from '../lib/delivery-document';
import { Service } from 'egg';
import { randomUUID } from 'node:crypto';
import { persistentArticleContent } from '../lib/article-content';
import type { ArticleInput } from '../lib/article-document';
import { articleMetadata } from '../lib/article-fields';

export default class ArticleBusiness extends Service {
	async markDelivery(id: string, input: DeliveryInput) {
		return this.service.article.markDelivery(id, input.revision, async (article) => {
			await this.service.image.validate(article.resources);
			const now = new Date().toISOString();
			const record: Delivery = {
				id: randomUUID(),
				method: input.method,
				article: {
					...article,
					content: persistentArticleContent(article.content, article.resources),
				},
				createdAt: now,
				updatedAt: now,
				deletedAt: null,
				revision: 1,
			};
			return record;
		});
	}
	async deliveries(id: string) {
		return this.service.article.deliveries(id);
	}
	async delivery(id: string, key: string) {
		const result = await this.service.article.delivery(id, key);
		const article = result.article;
		return {
			...result,
			article: {
				...article,
				content: persistentArticleContent(article.content, article.resources),
			},
		};
	}
	async list(deleted = false) {
		return this.service.article.list(deleted);
	}
	async rename(id: string, name: string, revision: number) {
		return articleMetadata(await this.service.article.rename(id, name, revision));
	}
	async duplicate(id: string, revision: number) {
		return this.service.article.duplicate(id, revision, async (content, resources) => {
			await this.service.image.validate(resources);
			return persistentArticleContent(content, resources);
		});
	}
	async setDeleted(id: string, revision: number, deleted: boolean) {
		return articleMetadata(await this.service.article.setDeleted(id, revision, deleted));
	}
	async create(input: ArticleInput) {
		await this.service.image.validate(input.resources);
		const now = new Date().toISOString();
		return this.service.article.create({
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
		const document = await this.service.article.read(id, deleted);
		return {
			...document,
			content: persistentArticleContent(document.content, document.resources),
		};
	}
	async update(id: string, input: ArticleInput, revision: number) {
		return this.service.article.update(id, input, revision, async (content, resources) => {
			await this.service.image.validate(resources);
			return persistentArticleContent(content, resources);
		});
	}
}
