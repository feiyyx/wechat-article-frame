import { z } from 'zod';
import {
	articleInputSchema,
	articleDocumentSchema,
	articleIdSchema,
	articleRevisionSchema,
} from './article-document';

const draftFields = articleInputSchema.extend({
	type: z.literal('article-draft'),
	name: z.string().trim().max(120, '草稿名称最多 120 个字符。'),
	sourceArticleId: articleIdSchema.nullable(),
	sourceArticleRevision: articleRevisionSchema.shape.revision.nullable(),
});
function sourcePair(value: {
	sourceArticleId: string | null;
	sourceArticleRevision: number | null;
}) {
	return (value.sourceArticleId === null) === (value.sourceArticleRevision === null);
}
const sourceMessage = {
	message: '来源文章 ID 和修订号必须同时提供或同时为空。',
	path: ['sourceArticleRevision'],
};
export const draftInputSchema = draftFields.refine(sourcePair, sourceMessage);
export const draftUpdateSchema = draftFields
	.extend(articleRevisionSchema.shape)
	.refine(sourcePair, sourceMessage);
const documentFields = draftFields.extend({
	id: articleDocumentSchema.shape.id,
	deletedAt: articleDocumentSchema.shape.deletedAt,
	createdAt: articleDocumentSchema.shape.createdAt,
	updatedAt: articleDocumentSchema.shape.updatedAt,
	revision: articleDocumentSchema.shape.revision,
});
export const draftDocumentSchema = documentFields.refine(sourcePair, sourceMessage);
export const draftMetadataSchema = documentFields
	.pick({
		id: true,
		type: true,
		name: true,
		title: true,
		status: true,
		sourceArticleId: true,
		sourceArticleRevision: true,
		deletedAt: true,
		createdAt: true,
		updatedAt: true,
		revision: true,
	})
	.refine(sourcePair, sourceMessage);
export const draftListSchema = z
	.object({
		drafts: z.array(draftMetadataSchema),
		issues: z.array(
			z.object({ id: articleIdSchema, code: z.string(), message: z.string() }).strict(),
		),
	})
	.strict();
export type DraftInput = z.infer<typeof draftInputSchema>;
export type DraftDocument = z.infer<typeof draftDocumentSchema>;
export type DraftMetadata = z.infer<typeof draftMetadataSchema>;
export type DraftList = z.infer<typeof draftListSchema>;
