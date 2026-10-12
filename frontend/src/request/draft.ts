import type {
	DraftDocument,
	DraftInput,
	DraftMetadata,
	DraftList,
} from '../../../backend/app/lib/draft-document';
import {
	DocumentRequestError,
	readResponse,
	requestDocument,
	writeDocument,
} from './document';

export async function listDrafts(signal?: AbortSignal, deleted = false): Promise<DraftList> {
	const { draftListSchema } = await import('../../../backend/app/lib/draft-document');
	const result = await requestDocument(
		async (signal) => {
			return readResponse(
				await fetch(deleted ? '/api/drafts?deleted=true' : '/api/drafts', {
					signal,
					cache: 'no-store',
					credentials: 'same-origin',
					headers: { Accept: 'application/json' },
				}),
			);
		},
		draftListSchema,
		signal,
		'草稿',
	);
	const ids = new Set(
		result.drafts.map((draft) => {
			return draft.id;
		}),
	);
	if (
		ids.size !== result.drafts.length ||
		result.drafts.some((draft) => {
			return Boolean(draft.deletedAt) !== deleted;
		})
	) {
		throw new DocumentRequestError(
			'INVALID_RESPONSE',
			'草稿列表范围或记录不一致，请重新读取核对。',
		);
	}
	return result;
}

export async function readArticleDrafts(id: string, signal?: AbortSignal): Promise<DraftList> {
	const { articleIdSchema } = await import('../../../backend/app/lib/article-document');
	const { draftListSchema } = await import('../../../backend/app/lib/draft-document');
	const parsed = articleIdSchema.parse(id);
	const result = await requestDocument(
		async (signal) => {
			return readResponse(
				await fetch(`/api/articles/${parsed}/drafts`, {
					signal,
					cache: 'no-store',
					credentials: 'same-origin',
					headers: { Accept: 'application/json' },
				}),
			);
		},
		draftListSchema,
		signal,
		'草稿',
	);
	if (
		result.drafts.some((draft) => {
			return draft.sourceArticleId !== id || draft.deletedAt !== null;
		})
	) {
		throw new DocumentRequestError(
			'INVALID_RESPONSE',
			'关联草稿状态与文章不一致，当前内容已保留。',
		);
	}
	return result;
}

export async function readDraft(
	id: string,
	signal?: AbortSignal,
	deleted = false,
): Promise<DraftDocument> {
	const { articleIdSchema } = await import('../../../backend/app/lib/article-document');
	const { draftDocumentSchema } = await import('../../../backend/app/lib/draft-document');
	const parsed = articleIdSchema.safeParse(id);
	if (!parsed.success) {
		throw new DocumentRequestError('INVALID_ID', '草稿链接中的 ID 不正确，请检查链接。');
	}
	const document = await requestDocument(
		async (signal) => {
			return readResponse(
				await fetch(`/api/drafts/${parsed.data}${deleted ? '?deleted=true' : ''}`, {
					signal,
					cache: 'no-store',
					credentials: 'same-origin',
					headers: { Accept: 'application/json' },
				}),
			);
		},
		draftDocumentSchema,
		signal,
		'草稿',
	);
	if (document.id !== parsed.data || Boolean(document.deletedAt) !== deleted) {
		throw new DocumentRequestError(
			'INVALID_RESPONSE',
			'服务返回的草稿与请求不一致，当前内容已保留。',
		);
	}
	return document;
}

export async function saveDraft(
	input: DraftInput,
	previous: Pick<DraftDocument, 'id' | 'revision'> | null,
	overwrite = false,
): Promise<DraftDocument> {
	const { articleIdSchema } = await import('../../../backend/app/lib/article-document');
	const { draftInputSchema, draftDocumentSchema } =
		await import('../../../backend/app/lib/draft-document');
	const parsed = draftInputSchema.safeParse(input);
	if (!parsed.success || (previous && !articleIdSchema.safeParse(previous.id).success)) {
		throw new DocumentRequestError(
			'INVALID_PARAMETER',
			!parsed.success
				? (parsed.error.issues[0]?.message ?? '请检查草稿内容。')
				: '草稿 ID 不正确。',
		);
	}
	const saved = await requestDocument(
		async (signal) => {
			return writeDocument(
				previous
					? `/api/drafts/${previous.id}${overwrite ? '/overwrite' : ''}`
					: '/api/drafts',
				previous ? 'PUT' : 'POST',
				previous ? { ...parsed.data, revision: previous.revision } : parsed.data,
				signal,
			);
		},
		draftDocumentSchema,
		undefined,
		'草稿',
	);
	if (
		(previous && (saved.id !== previous.id || saved.revision !== previous.revision + 1)) ||
		(!previous && saved.revision !== 1) ||
		saved.deletedAt !== null ||
		saved.sourceArticleId !== parsed.data.sourceArticleId ||
		saved.sourceArticleRevision !== parsed.data.sourceArticleRevision
	) {
		throw new DocumentRequestError(
			'INVALID_RESPONSE',
			'草稿保存结果与请求不一致，请保留内容并核对保存结果。',
		);
	}
	return saved;
}

export async function changeDraftDeletion(
	document: DraftMetadata,
	deleted: boolean,
): Promise<DraftMetadata> {
	const { articleIdSchema, articleRevisionSchema } =
		await import('../../../backend/app/lib/article-document');
	const { draftMetadataSchema } = await import('../../../backend/app/lib/draft-document');
	const id = articleIdSchema.parse(document.id);
	const body = articleRevisionSchema.parse({ revision: document.revision });
	const result = await requestDocument(
		async (signal) => {
			return writeDocument(
				`/api/drafts/${id}${deleted ? '' : '/restore'}`,
				deleted ? 'DELETE' : 'POST',
				body,
				signal,
			);
		},
		draftMetadataSchema,
		undefined,
		'草稿',
	);
	const expectedRevision = document.revision + (Boolean(document.deletedAt) === deleted ? 0 : 1);
	if (
		result.id !== id ||
		result.revision !== expectedRevision ||
		Boolean(result.deletedAt) !== deleted
	) {
		throw new DocumentRequestError(
			'INVALID_RESPONSE',
			'草稿删除或恢复结果无法确认，请重新读取核对，当前内容已保留。',
		);
	}
	return result;
}
