import type {
	ArticleDocument,
	ArticleInput,
	ArticleList,
	ArticleMetadata,
} from '../../../backend/app/lib/article-document';
import type { ArticleRead } from '../../../backend/app/lib/article-read';

import {
	DocumentRequestError as ArticleRequestError,
	readResponse as responseData,
	requestDocument as requestArticle,
	writeDocument as writeArticle,
} from './document';

export { ArticleRequestError };

export async function listArticles(signal?: AbortSignal, deleted = false): Promise<ArticleList> {
	const { articleListSchema } = await import('../../../backend/app/lib/article-document');
	return requestArticle(
		async (signal) => {
			return responseData(
				await fetch(deleted ? '/api/articles?deleted=true' : '/api/articles', {
					signal,
					cache: 'no-store',
					credentials: 'same-origin',
					headers: { Accept: 'application/json' },
				}),
			);
		},
		articleListSchema,
		signal,
	);
}

export async function renameArticle(
	document: ArticleMetadata,
	name: string,
): Promise<ArticleMetadata> {
	const { articleRenameSchema, articleMetadataSchema, articleIdSchema } =
		await import('../../../backend/app/lib/article-document');
	const parsed = articleRenameSchema.safeParse({ name, revision: document.revision });
	const id = articleIdSchema.safeParse(document.id);
	if (!parsed.success || !id.success) {
		throw new ArticleRequestError(
			'INVALID_PARAMETER',
			!parsed.success
				? (parsed.error.issues[0]?.message ?? '请检查文章名称。')
				: '文章 ID 不正确。',
		);
	}
	const renamed = await requestArticle(async (signal) => {
		return writeArticle(`/api/articles/${id.data}/name`, 'PATCH', parsed.data, signal);
	}, articleMetadataSchema);
	if (
		renamed.id !== id.data ||
		renamed.revision !== document.revision + 1 ||
		renamed.name !== parsed.data.name ||
		renamed.deletedAt !== null
	) {
		throw new ArticleRequestError(
			'INVALID_RESPONSE',
			'重命名结果与请求不一致，请刷新列表确认。当前草稿已保留。',
		);
	}
	return renamed;
}

export async function readArticle(
	id: string,
	signal?: AbortSignal,
	deleted = false,
): Promise<ArticleRead> {
	const { articleIdSchema } = await import('../../../backend/app/lib/article-document');
	const { articleReadSchema } = await import('../../../backend/app/lib/article-read');
	const parsed = articleIdSchema.safeParse(id);
	if (!parsed.success) {
		throw new ArticleRequestError('INVALID_ID', '文章链接中的 ID 不正确，请检查链接。');
	}
	const document = await requestArticle(
		async (signal) => {
			const response = await fetch(
				`/api/articles/${parsed.data}${deleted ? '?deleted=true' : ''}`,
				{
					signal,
					cache: 'no-store',
					credentials: 'same-origin',
					headers: { Accept: 'application/json' },
				},
			);
			const envelope: unknown = await response.json();
			const data = await responseData({
				ok: response.ok,
				json: async () => {
					return envelope;
				},
			});
			return {
				...(data as Record<string, unknown>),
				draftState: (envelope as { draftState?: unknown }).draftState,
			};
		},
		articleReadSchema,
		signal,
	);
	if (document.id !== parsed.data || Boolean(document.deletedAt) !== deleted) {
		throw new ArticleRequestError(
			'INVALID_RESPONSE',
			'服务返回的文章与请求不一致，当前草稿已保留。',
		);
	}
	if (
		document.draftState.status === 'available' &&
		document.draftState.drafts.some((draft) => {
			return draft.sourceArticleId !== parsed.data || draft.deletedAt !== null;
		})
	) {
		throw new ArticleRequestError(
			'INVALID_RESPONSE',
			'关联草稿状态与文章不一致，当前内容已保留。',
		);
	}
	return document;
}

export async function saveArticle(
	input: ArticleInput,
	document: Pick<ArticleDocument, 'id' | 'revision'> | null,
): Promise<ArticleDocument> {
	const { articleInputSchema, articleDocumentSchema } =
		await import('../../../backend/app/lib/article-document');
	const parsed = articleInputSchema.safeParse(input);
	if (!parsed.success) {
		throw new ArticleRequestError(
			'INVALID_PARAMETER',
			parsed.error.issues[0]?.message ?? '请检查文章内容。',
		);
	}
	const saved = await requestArticle(async (signal) => {
		return writeArticle(
			document ? `/api/articles/${document.id}` : '/api/articles',
			document ? 'PUT' : 'POST',
			document ? { ...parsed.data, revision: document.revision } : parsed.data,
			signal,
		);
	}, articleDocumentSchema);
	if (
		(document && (saved.id !== document.id || saved.revision !== document.revision + 1)) ||
		(!document && saved.revision !== 1) ||
		saved.deletedAt !== null
	) {
		throw new ArticleRequestError(
			'INVALID_RESPONSE',
			'服务返回的保存结果与请求不一致，当前草稿已保留。',
		);
	}
	return saved;
}

export async function duplicateArticle(document: ArticleMetadata): Promise<ArticleDocument> {
	const { articleRevisionSchema, articleDocumentSchema, articleIdSchema } =
		await import('../../../backend/app/lib/article-document');
	const body = articleRevisionSchema.parse({ revision: document.revision });
	const id = articleIdSchema.parse(document.id);
	const copy = await requestArticle(async (signal) => {
		return writeArticle(`/api/articles/${id}/duplicate`, 'POST', body, signal);
	}, articleDocumentSchema);
	if (copy.id === id || copy.revision !== 1 || copy.deletedAt !== null) {
		throw new ArticleRequestError(
			'INVALID_RESPONSE',
			'副本结果无法确认，请刷新列表检查；原文章未被覆盖。',
		);
	}
	return copy;
}

export async function changeArticleDeletion(
	document: ArticleMetadata,
	deleted: boolean,
): Promise<ArticleMetadata> {
	const { articleRevisionSchema, articleMetadataSchema, articleIdSchema } =
		await import('../../../backend/app/lib/article-document');
	const body = articleRevisionSchema.parse({ revision: document.revision });
	const id = articleIdSchema.parse(document.id);
	const result = await requestArticle(async (signal) => {
		return writeArticle(
			`/api/articles/${id}${deleted ? '' : '/restore'}`,
			deleted ? 'DELETE' : 'POST',
			body,
			signal,
		);
	}, articleMetadataSchema);
	const expectedRevision = document.revision + (Boolean(document.deletedAt) === deleted ? 0 : 1);
	if (
		result.id !== id ||
		result.revision !== expectedRevision ||
		Boolean(result.deletedAt) !== deleted
	) {
		throw new ArticleRequestError(
			'INVALID_RESPONSE',
			'删除或恢复结果无法确认，请刷新列表检查。当前编辑内容已保留。',
		);
	}
	return result;
}
