import { DocumentRepository, type DocumentFileSystem } from './document-repository';
import { randomUUID } from 'node:crypto';
import {
	templateDocumentSchema,
	type TemplateDocument,
	type TemplateInput,
	type TemplateMetadata,
} from './template-document';
import { templateInput, templateMetadata } from './template-fields';

export class TemplateRepository extends DocumentRepository<
	TemplateDocument,
	TemplateInput,
	TemplateMetadata
> {
	constructor(directory: string, io?: DocumentFileSystem) {
		super(
			directory,
			{
				namespace: 'templates',
				fileName: 'template.json',
				label: '模板',
				prefix: 'TEMPLATE',
				schema: templateDocumentSchema,
				metadata: templateMetadata,
			},
			io,
		);
	}
	async update(
		id: string,
		input: TemplateInput,
		revision: number,
		normalize: (content: string, resources: TemplateInput['resources']) => Promise<string>,
	) {
		return this.patch(id, input, revision, async (fields) => {
			return { ...fields, content: await normalize(fields.content!, fields.resources ?? []) };
		});
	}
	async list(deleted = false) {
		const result = await this.scan(deleted);
		return { templates: result.documents, issues: result.issues };
	}
	async atRevision<T>(
		id: string,
		revision: number,
		operation: (document: TemplateDocument) => Promise<T>,
	) {
		return this.withDocument(id, revision, operation);
	}
	async rename(id: string, name: string, revision: number) {
		return this.patch(id, { name }, revision);
	}
	async duplicate(
		id: string,
		revision: number,
		normalize: (content: string, resources: TemplateInput['resources']) => Promise<string>,
	) {
		return this.withDocument(id, revision, async (source) => {
			const now = new Date().toISOString();
			return this.create({
				...templateInput(source),
				name: source.name.slice(0, 117) + ' 副本',
				content: await normalize(source.content, source.resources),
				id: randomUUID(),
				revision: 1,
				deletedAt: null,
				createdAt: now,
				updatedAt: now,
			});
		});
	}
}
