import { z } from 'zod';
import {
	articleInputSchema,
	articleDocumentSchema,
	articleListSchema,
	articleRevisionSchema,
} from './article-document';

const fields = {
	type: z.literal('template'),
	name: z.string().trim().min(1, '请输入模板名称。').max(120, '模板名称最多 120 个字符。'),
	content: z.string().max(2_000_000, '模板正文过大，请缩小后重试。'),
};
export const templateInputSchema = articleInputSchema.extend(fields);
export const templateUpdateSchema = templateInputSchema.extend({
	revision: articleDocumentSchema.shape.revision,
});
export const templateDocumentSchema = articleDocumentSchema.extend(fields);
export const templateMetadataSchema = templateDocumentSchema.pick({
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
export const templateRenameSchema = templateInputSchema
	.pick({ name: true })
	.extend(articleRevisionSchema.shape);
export const templateArticleSchema = articleInputSchema
	.pick({ name: true })
	.extend(articleRevisionSchema.shape)
	.strict();
export const templateApplicationQuerySchema = z
	.object({
		revision: z
			.string()
			.regex(/^[1-9]\d*$/)
			.transform(Number)
			.pipe(articleRevisionSchema.shape.revision),
	})
	.strict();
export const templateListSchema = z
	.object({
		templates: z.array(templateMetadataSchema),
		issues: articleListSchema.shape.issues,
	})
	.strict();
export type TemplateInput = z.infer<typeof templateInputSchema>;
export type TemplateDocument = z.infer<typeof templateDocumentSchema>;
export type TemplateMetadata = z.infer<typeof templateMetadataSchema>;
export type TemplateList = z.infer<typeof templateListSchema>;
