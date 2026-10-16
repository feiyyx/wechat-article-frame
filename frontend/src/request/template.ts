import type { TemplateDocument, TemplateInput } from '../../../backend/app/lib/template-document';
import {
	DocumentRequestError,
	requestDocument,
	readResponse,
	writeDocument,
} from './document';

export { DocumentRequestError as TemplateRequestError };

export async function readTemplate(id: string, signal?: AbortSignal): Promise<TemplateDocument> {
	const { articleIdSchema } = await import('../../../backend/app/lib/article-document');
	const { templateDocumentSchema } = await import('../../../backend/app/lib/template-document');
	const parsed = articleIdSchema.safeParse(id);
	if (!parsed.success) {
		throw new DocumentRequestError('INVALID_ID', '模板链接中的 ID 不正确，请检查链接。');
	}
	const document = await requestDocument(
		async (signal) => {
			return readResponse(
				await fetch(`/api/templates/${parsed.data}`, {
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
	if (document.id !== parsed.data || document.deletedAt !== null) {
		throw new DocumentRequestError(
			'INVALID_RESPONSE',
			'服务返回的模板与请求不一致，当前内容已保留。',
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
