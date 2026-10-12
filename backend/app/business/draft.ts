import { Service } from 'egg';
import { randomUUID } from 'node:crypto';
import { persistentArticleContent } from '../lib/article-content';
import type { DraftInput } from '../lib/draft-document';
import { draftMetadata } from '../lib/draft-fields';

export default class DraftBusiness extends Service {
	async create(input: DraftInput) {
		const now = new Date().toISOString();
		return this.service.draft.create({
			...input,
			content: persistentArticleContent(input.content),
			id: randomUUID(),
			deletedAt: null,
			createdAt: now,
			updatedAt: now,
			revision: 1,
		});
	}
	async read(id: string, deleted = false) {
		const document = await this.service.draft.read(id, deleted);
		return { ...document, content: persistentArticleContent(document.content) };
	}
	async list(deleted = false) {
		return this.service.draft.list(deleted);
	}
	async forArticle(id: string) {
		return this.service.draft.forArticle(id);
	}
	async overwrite(id: string, input: DraftInput, revision: number) {
		return this.service.draft.overwrite(id, input, revision, persistentArticleContent);
	}
	async update(id: string, input: DraftInput, revision: number) {
		return this.service.draft.update(id, input, revision, persistentArticleContent);
	}
	async setDeleted(id: string, revision: number, deleted: boolean) {
		return draftMetadata(await this.service.draft.setDeleted(id, revision, deleted));
	}
}
