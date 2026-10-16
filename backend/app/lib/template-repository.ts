import { DocumentRepository, type DocumentFileSystem } from './document-repository';
import {
	templateDocumentSchema,
	type TemplateDocument,
	type TemplateInput,
	type TemplateMetadata,
} from './template-document';
import { templateMetadata } from './template-fields';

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
}
