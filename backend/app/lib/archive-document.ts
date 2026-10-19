import { z } from 'zod';
import { articleInputSchema, articleDocumentSchema } from './article-document';
import { templateDocumentSchema } from './template-document';
import { archiveFormatVersion, archiveMaxBytes } from './archive-policy';

export const archiveInputSchema = articleInputSchema.extend({
	type: z.enum(['article', 'template']),
});
export const archiveDocumentSchema = articleDocumentSchema.extend({
	type: archiveInputSchema.shape.type,
});
export const importedDocumentSchema = z.discriminatedUnion('type', [
	articleDocumentSchema,
	templateDocumentSchema,
]);
export type ImportedDocument = z.infer<typeof importedDocumentSchema>;
export type ArchiveInput = z.infer<typeof archiveInputSchema>;
export type ArchiveDocument = z.infer<typeof archiveDocumentSchema>;
export const archiveManifestSchema = z
	.object({
		formatVersion: z.literal(archiveFormatVersion),
		type: z.literal('wechat-article-frame-package'),
		documentType: archiveInputSchema.shape.type,
		documentPath: z.enum(['article.json', 'template.json']),
		styleVersion: articleInputSchema.shape.styleVersion,
		exportedAt: z.iso.datetime(),
		complete: z.literal(true),
		files: z
			.array(
				z
					.object({
						path: z.string(),
						role: z.enum([
							'document',
							'stylesheet',
							'preview',
							'instructions',
							'image',
						]),
						size: z.number().int().nonnegative().max(archiveMaxBytes),
						sha256: z.string().regex(/^[0-9a-f]{64}$/),
					})
					.strict(),
			)
			.max(204),
		externalImages: z.array(z.url({ protocol: /^https?$/ })),
	})
	.strict()
	.refine((manifest) => {
		return manifest.documentPath === `${manifest.documentType}.json`;
	}, '文档包类型和路径不一致。');
export type ArchiveManifest = z.infer<typeof archiveManifestSchema>;
