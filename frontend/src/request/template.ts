import type {
	TemplateDocument,
	TemplateInput,
	TemplateList,
	TemplateMetadata,
} from '../../../backend/app/lib/template-document';
import type { ArticleDocument } from '../../../backend/app/lib/article-document';
import {
	DocumentRequestError,
	requestDocument,
	readResponse,
	writeDocument,
} from './document';

export { DocumentRequestError as TemplateRequestError };

export async function listTemplates(signal?: AbortSignal, deleted = false): Promise<TemplateList> {
	const { templateListSchema } = await import('../../../backend/app/lib/template-document');
	return requestDocument(
		async (signal) => {
			return readResponse(
				await fetch(deleted ? '/api/templates?deleted=true' : '/api/templates', {
					signal,
					cache: 'no-store',
					credentials: 'same-origin',
					headers: { Accept: 'application/json' },
				}),
			);
		},
		templateListSchema,
		signal,
		'模板',
	);
}

export async function readTemplate(
	id: string,
	signal?: AbortSignal,
	deleted = false,
): Promise<TemplateDocument> {
	const { articleIdSchema } = await import('../../../backend/app/lib/article-document');
	const { templateDocumentSchema } = await import('../../../backend/app/lib/template-document');
	const parsed = articleIdSchema.safeParse(id);
	if (!parsed.success) {
		throw new DocumentRequestError('INVALID_ID', '模板链接中的 ID 不正确，请检查链接。');
	}
	const document = await requestDocument(
		async (signal) => {
			return readResponse(
				await fetch(`/api/templates/${parsed.data}${deleted ? '?deleted=true' : ''}`, {
					signal,
					cache: 'no-store',
					credentials: 'same-origin',
					headers: { Accept: 'application/json' },
				}),
			);
		},
		templateDocumentSchema,
		signal,
		'模板',
	);
	if (document.id !== parsed.data || Boolean(document.deletedAt) !== deleted) {
		throw new DocumentRequestError(
			'INVALID_RESPONSE',
			'服务返回的模板与请求不一致，当前内容已保留。',
		);
	}
	return document;
}

async function targetIdentity(target: TemplateMetadata) {
	const { articleIdSchema, articleRevisionSchema } =
		await import('../../../backend/app/lib/article-document');
	const id = articleIdSchema.safeParse(target.id);
	const revision = articleRevisionSchema.safeParse({ revision: target.revision });
	if (!id.success || !revision.success) {
		throw new DocumentRequestError('INVALID_PARAMETER', '模板标识或修订不正确，请刷新列表。');
	}
	return { id: id.data, revision: revision.data.revision };
}

export async function prepareTemplateApplication(
	target: TemplateMetadata,
	externalSignal?: AbortSignal,
): Promise<TemplateDocument> {
	const identity = await targetIdentity(target);
	const { templateDocumentSchema } = await import('../../../backend/app/lib/template-document');
	const document = await requestDocument(
		async (signal) => {
			return readResponse(
				await fetch(
					`/api/templates/${identity.id}/application?revision=${identity.revision}`,
					{
						signal,
						credentials: 'same-origin',
						cache: 'no-store',
						headers: { Accept: 'application/json' },
					},
				),
			);
		},
		templateDocumentSchema,
		externalSignal,
		'模板',
	);
	if (
		document.id !== identity.id ||
		document.revision !== identity.revision ||
		document.deletedAt !== null
	) {
		throw new DocumentRequestError(
			'INVALID_RESPONSE',
			'模板版本与所选内容不一致，请刷新选择。当前文章已保留。',
		);
	}
	return document;
}

export async function createArticleFromTemplate(
	target: TemplateMetadata,
	name: string,
): Promise<ArticleDocument> {
	const identity = await targetIdentity(target);
	const { templateArticleSchema } = await import('../../../backend/app/lib/template-document');
	const { articleDocumentSchema } = await import('../../../backend/app/lib/article-document');
	const input = templateArticleSchema.safeParse({ name, revision: identity.revision });
	if (!input.success) {
		throw new DocumentRequestError(
			'INVALID_PARAMETER',
			input.error.issues[0]?.message ?? '请检查文章名称。',
		);
	}
	const article = await requestDocument(async (signal) => {
		return writeDocument(`/api/templates/${identity.id}/articles`, 'POST', input.data, signal);
	}, articleDocumentSchema);
	if (
		article.id === identity.id ||
		article.revision !== 1 ||
		article.deletedAt !== null ||
		article.name !== input.data.name
	) {
		throw new DocumentRequestError(
			'INVALID_RESPONSE',
			'新文章结果无法确认，请先到文章列表核对；当前编辑内容已保留。',
		);
	}
	return article;
}

export async function renameTemplate(
	target: TemplateMetadata,
	name: string,
): Promise<TemplateMetadata> {
	const { templateRenameSchema, templateMetadataSchema } =
		await import('../../../backend/app/lib/template-document');
	const identity = await targetIdentity(target);
	const input = templateRenameSchema.safeParse({ name, revision: identity.revision });
	if (!input.success) {
		throw new DocumentRequestError(
			'INVALID_PARAMETER',
			input.error.issues[0]?.message ?? '请检查模板名称。',
		);
	}
	const renamed = await requestDocument(
		async (signal) => {
			return writeDocument(`/api/templates/${identity.id}/name`, 'PATCH', input.data, signal);
		},
		templateMetadataSchema,
		undefined,
		'模板',
	);
	if (
		renamed.id !== identity.id ||
		renamed.revision !== identity.revision + 1 ||
		renamed.name !== input.data.name ||
		renamed.deletedAt !== null
	) {
		throw new DocumentRequestError(
			'INVALID_RESPONSE',
			'模板重命名结果无法确认，请刷新列表核对。',
		);
	}
	return renamed;
}

export async function duplicateTemplate(target: TemplateMetadata): Promise<TemplateDocument> {
	const identity = await targetIdentity(target);
	const { templateDocumentSchema } = await import('../../../backend/app/lib/template-document');
	const document = await requestDocument(
		async (signal) => {
			return writeDocument(
				`/api/templates/${identity.id}/duplicate`,
				'POST',
				{ revision: identity.revision },
				signal,
			);
		},
		templateDocumentSchema,
		undefined,
		'模板',
	);
	if (document.id === identity.id || document.revision !== 1 || document.deletedAt !== null) {
		throw new DocumentRequestError(
			'INVALID_RESPONSE',
			'模板副本结果无法确认，请刷新列表核对。',
		);
	}
	return document;
}

export async function changeTemplateDeletion(
	target: TemplateMetadata,
	deleted: boolean,
): Promise<TemplateMetadata> {
	const identity = await targetIdentity(target);
	const { templateMetadataSchema } = await import('../../../backend/app/lib/template-document');
	const document = await requestDocument(
		async (signal) => {
			return writeDocument(
				`/api/templates/${identity.id}${deleted ? '' : '/restore'}`,
				deleted ? 'DELETE' : 'POST',
				{ revision: identity.revision },
				signal,
			);
		},
		templateMetadataSchema,
		undefined,
		'模板',
	);
	const expected = identity.revision + (Boolean(target.deletedAt) === deleted ? 0 : 1);
	if (
		document.id !== identity.id ||
		document.revision !== expected ||
		Boolean(document.deletedAt) !== deleted
	) {
		throw new DocumentRequestError(
			'INVALID_RESPONSE',
			'模板删除或恢复结果无法确认，请刷新列表核对。',
		);
	}
	return document;
}

export async function saveTemplate(
	input: TemplateInput,
	target: Pick<TemplateDocument, 'id' | 'revision'> | null,
): Promise<TemplateDocument> {
	const { templateInputSchema, templateDocumentSchema } =
		await import('../../../backend/app/lib/template-document');
	const parsed = templateInputSchema.safeParse(input);
	if (!parsed.success) {
		throw new DocumentRequestError(
			'INVALID_PARAMETER',
			parsed.error.issues[0]?.message ?? '请检查模板名称和内容。',
		);
	}
	const document = await requestDocument(
		async (signal) => {
			return writeDocument(
				target ? `/api/templates/${target.id}` : '/api/templates',
				target ? 'PUT' : 'POST',
				target ? { ...parsed.data, revision: target.revision } : parsed.data,
				signal,
			);
		},
		templateDocumentSchema,
		undefined,
		'模板',
	);
	if (
		(target && (document.id !== target.id || document.revision !== target.revision + 1)) ||
		(!target && document.revision !== 1) ||
		document.deletedAt !== null
	) {
		throw new DocumentRequestError(
			'INVALID_RESPONSE',
			'模板保存结果与请求不一致，请保留内容并重新打开核对。',
		);
	}
	return document;
}
