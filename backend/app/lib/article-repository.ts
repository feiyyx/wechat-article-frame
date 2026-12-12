import { randomUUID } from 'node:crypto';
import { DocumentRepository, type DocumentFileSystem } from './document-repository';
import {
	articleDocumentSchema,
	type ArticleDocument,
	type ArticleInput,
	type ArticleMetadata,
} from './article-document';
import { articleInput, articleMetadata } from './article-fields';

export class ArticleRepository extends DocumentRepository<
	ArticleDocument,
	ArticleInput,
	ArticleMetadata
> {
	constructor(directory: string, io?: DocumentFileSystem) {
		super(
			directory,
			{
				namespace: 'articles',
				fileName: 'article.json',
				label: '文章',
				prefix: 'ARTICLE',
				schema: articleDocumentSchema,
				metadata: articleMetadata,
			},
			io,
		);
	}
	async list(deleted = false) {
		const result = await this.scan(deleted);
		return { articles: result.documents, issues: result.issues };
	}
	async atRevision<T>(
		id: string,
		revision: number,
		operation: (article: ArticleDocument) => Promise<T>,
	) {
		return this.withDocument(id, revision, operation);
	}
	async update(
		value: string,
		input: ArticleInput,
		revision: number,
		normalize?: (
			content: string,
			resources: ArticleInput['resources'],
		) => string | Promise<string>,
	) {
		return this.patch(value, input, revision, async (fields) => {
			return normalize && fields.content !== undefined
				? { ...fields, content: await normalize(fields.content, fields.resources ?? []) }
				: fields;
		});
	}
	async rename(value: string, name: string, revision: number) {
		return this.patch(value, { name }, revision);
	}
	async duplicate(
		value: string,
		revision: number,
		normalize: (
			content: string,
			resources: ArticleInput['resources'],
		) => string | Promise<string>,
	) {
		return this.withDocument(value, revision, async (source) => {
			const now = new Date().toISOString();
			return this.create({
				...articleInput(source),
				name: source.name.slice(0, 117) + ' 副本',
				content: await normalize(source.content, source.resources),
				id: randomUUID(),
				deletedAt: null,
				createdAt: now,
				updatedAt: now,
				revision: 1,
			});
		});
	}
}
