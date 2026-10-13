import {
	DocumentRepository,
	serialDocumentWrite,
	type DocumentFileSystem,
} from './document-repository';
import { ArticleRepository } from './article-repository';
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
	async forArticle(id: string) {
		const result = await this.list();
		return {
			...result,
			drafts: result.drafts.filter((draft) => {
				return draft.sourceArticleId === id;
			}),
		};
	}
	private async association<T>(id: string, operation: () => Promise<T>) {
		return serialDocumentWrite(`${this.directory}/current-draft/${id}`, operation);
	}
	private async current(id: string) {
		const state = await this.forArticle(id);
		if (state.issues.length) {
			throw new ApiError(
				503,
				'DRAFT_STATE_UNAVAILABLE',
				'部分草稿无法读取，不能确认是否已有草稿。请检查草稿列表后重试，当前内容已保留。',
			);
		}
		return state.drafts[0] ?? null;
	}
	async create(document: DraftDocument) {
		const parsed = draftDocumentSchema.parse(document);
		if (!parsed.sourceArticleId) {
			return super.create(parsed);
		}
		return this.association(parsed.sourceArticleId, async () => {
			if (await this.current(parsed.sourceArticleId!)) {
				throw new ApiError(
					409,
					'DRAFT_EXISTS',
					'这篇文章已有草稿，请确认覆盖后保存。当前内容已保留。',
				);
			}
			return super.create(parsed);
		});
	}
	async overwrite(
		value: string,
		input: DraftInput,
		revision: number,
		normalize: (content: string) => string | Promise<string>,
	) {
		const { sourceArticleId, sourceArticleRevision } = input;
		if (sourceArticleId === null || sourceArticleRevision === null) {
			throw new ApiError(400, 'INVALID_PARAMETER', '覆盖关联草稿需要提供来源文章和修订号。');
		}
		return this.association(sourceArticleId, async () => {
			const current = await this.current(sourceArticleId);
			if (current && current.id !== value) {
				throw new ApiError(
					409,
					'DRAFT_CONFLICT',
					'当前草稿已变化，请重新核对覆盖目标。当前内容已保留。',
				);
			}
			return new ArticleRepository(this.directory).atRevision(
				sourceArticleId,
				sourceArticleRevision,
				async () => {
					return this.patch(value, input, revision, async (_fields, previous) => {
						if (
							previous.sourceArticleId !== null &&
							previous.sourceArticleId !== sourceArticleId
						) {
							throw new ApiError(
								409,
								'DRAFT_SOURCE_CHANGED',
								'不能覆盖另一篇文章的草稿，当前内容已保留。',
							);
						}
						return { ...input, content: await normalize(input.content) };
					});
				},
			);
		});
	}
	async update(
		value: string,
		input: DraftInput,
		revision: number,
		normalize?: (content: string) => string | Promise<string>,
	) {
		const write = () => {
			return this.patch(value, input, revision, async (_fields, previous) => {
				if (
					input.sourceArticleId !== previous.sourceArticleId ||
					input.sourceArticleRevision !== previous.sourceArticleRevision
				) {
					throw new ApiError(
						409,
						'DRAFT_SOURCE_CHANGED',
						'这份草稿的来源修订不能直接更换，请重新打开来源文章并确认覆盖，或另存为文章。',
					);
				}
				if (input.sourceArticleId !== null) {
					const state = await this.forArticle(input.sourceArticleId);
					if (state.drafts[0] && state.drafts[0].id !== value) {
						throw new ApiError(
							409,
							'DRAFT_RETAINED',
							'这份草稿是保留副本，请只读查看或另存为文章，原副本不会被覆盖。',
						);
					}
				}
				return {
					...input,
					content: normalize ? await normalize(input.content) : input.content,
				};
			});
		};
		if (input.sourceArticleId === null) {
			return write();
		}
		return this.association(input.sourceArticleId, async () => {
			return write();
		});
	}
}
