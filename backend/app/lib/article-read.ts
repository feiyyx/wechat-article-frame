import { articleDocumentSchema } from './article-document';
import { draftListSchema } from './draft-document';
import { z } from 'zod';

// Read-time association state never belongs to article.json.
export const articleReadSchema = articleDocumentSchema.extend({ draftState: draftListSchema });
export const articleDraftQuerySchema = z.object({}).strict();
export type ArticleRead = z.infer<typeof articleReadSchema>;
