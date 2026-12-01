import { articleDocumentSchema } from './article-document';
import { draftListSchema } from './draft-document';
import { z } from 'zod';

// Read-time association state never belongs to article.json. A draft directory that
// cannot be read must not turn a readable article into an error, and an unknown
// association must never be reported as "this article has no draft".
export const articleDraftStateSchema = z.discriminatedUnion('status', [
	draftListSchema.extend({ status: z.literal('available') }),
	z
		.object({
			status: z.literal('unavailable'),
			message: z.string(),
		})
		.strict(),
]);
export const articleReadSchema = articleDocumentSchema.extend({
	draftState: articleDraftStateSchema,
});
export const articleDraftQuerySchema = z.object({}).strict();
export type ArticleDraftState = z.infer<typeof articleDraftStateSchema>;
export type ArticleRead = z.infer<typeof articleReadSchema>;
