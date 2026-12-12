import { z } from 'zod';
import { articleDocumentSchema, articleRevisionSchema, articleIdSchema } from './article-document';
export const deliveryInputSchema = articleRevisionSchema.extend({
	method: z.enum(['clipboard', 'package', 'other']),
});
export type DeliveryInput = z.infer<typeof deliveryInputSchema>;
export const deliverySchema = z
	.object({
		id: articleIdSchema,
		article: articleDocumentSchema,
		method: deliveryInputSchema.shape.method,
		createdAt: z.iso.datetime(),
		updatedAt: z.iso.datetime(),
		revision: z.literal(1),
		deletedAt: z.null(),
	})
	.strict();
export const historySchema = z
	.object({
		items: z.array(
			deliverySchema
				.pick({ id: true, method: true, createdAt: true })
				.extend({
					articleId: articleIdSchema,
					articleRevision: articleRevisionSchema.shape.revision,
				}),
		),
		incomplete: z.boolean(),
	})
	.strict();
export type Delivery = z.infer<typeof deliverySchema>;
export type DeliveryHistory = z.infer<typeof historySchema>;
