import { z } from 'zod';
import { articleStyleVersion } from './article-style';

export const articleFormatVersion = 1;
export const articleMaxFileBytes = 8 * 1024 * 1024;
export const articleIdSchema = z.uuid().transform((id) => {
	return id.toLowerCase();
});
const revision = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER);
export const articleInputSchema = z
	.object({
		formatVersion: z.literal(articleFormatVersion),
		type: z.literal('article'),
		name: z.string().trim().min(1, '请输入文章名称。').max(120, '文章名称最多 120 个字符。'),
		title: z.string().trim().max(200),
		summary: z.string().trim().max(2000),
		author: z.string().trim().max(100),
		previewDate: z.iso.date().nullable(),
		content: z.string().max(2_000_000, '文章正文过大，请缩小后重试。'),
		styleVersion: z.literal(articleStyleVersion),
		status: z.literal('draft'),
		// C14 will add validated persistent image descriptors; C10 cannot accept them yet.
		resources: z.array(z.never()).max(0),
	})
	.strict();
export const articleUpdateSchema = articleInputSchema.extend({ revision });
export const articleDocumentSchema = articleInputSchema.extend({
	id: articleIdSchema,
	deletedAt: z.iso.datetime().nullable().default(null),
	createdAt: z.iso.datetime(),
	updatedAt: z.iso.datetime(),
	revision,
});
export const articleMetadataSchema = articleDocumentSchema.pick({
	id: true,
	type: true,
	name: true,
	title: true,
	status: true,
	deletedAt: true,
	createdAt: true,
	updatedAt: true,
	revision: true,
});
export const articleRenameSchema = articleInputSchema.pick({ name: true }).extend({ revision });
export const articleRevisionSchema = z.object({ revision }).strict();
export const articleQuerySchema = z
	.object({ deleted: z.enum(['true', 'false']).optional() })
	.strict();
export const articleListSchema = z
	.object({
		articles: z.array(articleMetadataSchema),
		issues: z.array(
			z.object({ id: articleIdSchema, code: z.string(), message: z.string() }).strict(),
		),
	})
	.strict();
export type ArticleInput = z.infer<typeof articleInputSchema>;
export type ArticleDocument = z.infer<typeof articleDocumentSchema>;
export type ArticleMetadata = z.infer<typeof articleMetadataSchema>;
export type ArticleList = z.infer<typeof articleListSchema>;

export { articleInput } from './article-fields';
