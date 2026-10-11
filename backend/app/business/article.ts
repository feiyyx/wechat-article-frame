import { Service } from 'egg';
import { randomUUID } from 'node:crypto';
import { persistentArticleContent } from '../lib/article-content';
import type { ArticleInput } from '../lib/article-document';
import { articleMetadata } from '../lib/article-fields';

export default class ArticleBusiness extends Service {
	async list() {
		return this.service.article.list();
	}
	async rename(id: string, name: string, revision: number) {
		return articleMetadata(await this.service.article.rename(id, name, revision));
	}
	async create(input: ArticleInput) {
		const now = new Date().toISOString();
		return this.service.article.create({
			...input,
			content: persistentArticleContent(input.content),
			id: randomUUID(),
			createdAt: now,
			updatedAt: now,
			revision: 1,
		});
	}
	async read(id: string) {
		const document = await this.service.article.read(id);
		return { ...document, content: persistentArticleContent(document.content) };
	}
	async update(id: string, input: ArticleInput, revision: number) {
		return this.service.article.update(
			id,
			{ ...input, content: persistentArticleContent(input.content) },
			revision,
		);
	}
}
