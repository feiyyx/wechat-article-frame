import { DocumentRepository, type DocumentFileSystem } from './document-repository';
import {
	draftDocumentSchema,
	type DraftDocument,
	type DraftInput,
	type DraftMetadata,
} from './draft-document';
import { draftMetadata } from './draft-fields';
import { ApiError } from './api-error';

export class DraftRepository extends DocumentRepository<DraftDocument, DraftInput, DraftMetadata> {
	constructor(directory: string, io?: DocumentFileSystem) {
		super(
			directory,
			{
				namespace: 'drafts',
				fileName: 'draft.json',
				label: '草稿',
				prefix: 'DRAFT',
				schema: draftDocumentSchema,
				metadata: draftMetadata,
			},
			io,
		);
	}
	async list(deleted = false) {
		const result = await this.scan(deleted);
		return { drafts: result.documents, issues: result.issues };
	}
	async update(
		value: string,
		input: DraftInput,
		revision: number,
		normalize?: (content: string) => string,
	) {
		return this.patch(value, input, revision, (_fields, previous) => {
			if (
				input.sourceArticleId !== previous.sourceArticleId ||
				input.sourceArticleRevision !== previous.sourceArticleRevision
			) {
				throw new ApiError(
					409,
					'DRAFT_SOURCE_CHANGED',
					'这份草稿的来源修订不能直接更换，请保留当前内容并建立新的工作草稿。',
				);
			}
			return { ...input, content: normalize ? normalize(input.content) : input.content };
		});
	}
}
