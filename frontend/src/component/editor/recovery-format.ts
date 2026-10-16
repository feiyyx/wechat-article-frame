import { z } from 'zod';
import { draftInputSchema } from '../../../../backend/app/lib/draft-document';
import { imageLimits } from '../../../../backend/app/lib/image-policy';
import { articleDocumentSchema } from '../../../../backend/app/lib/article-document';

const targetSchema = articleDocumentSchema
	.pick({
		id: true,
		revision: true,
		createdAt: true,
		updatedAt: true,
	})
	.extend({
		type: z.enum(['article', 'article-draft', 'template']),
		sourceArticleId: articleDocumentSchema.shape.id.nullable(),
		sourceArticleRevision: articleDocumentSchema.shape.revision.nullable(),
	})
	.strict();
export const recoverySchema = z
	.object({
		formatVersion: z.literal(1),
		id: z.string().max(160),
		sessionId: z.uuid(),
		documentKey: z.string().max(160),
		kind: z.enum(['article', 'template']),
		editable: draftInputSchema,
		pendingImages: z
			.array(
				z
					.object({
						id: z.uuid(),
						src: z.string().max(2048),
						name: z.string().max(255),
						lossless: z.boolean(),
						blob: z.custom<Blob>((value) => {
							return (
								value instanceof Blob &&
								value.size > 0 &&
								value.size <= imageLimits.inputBytes
							);
						}),
					})
					.strict(),
			)
			.max(200)
			.default([]),
		target: targetSchema.nullable(),
		baseline: draftInputSchema.nullable(),
		dirty: z.boolean(),
		savedAt: articleDocumentSchema.shape.updatedAt,
		resolvedAt: articleDocumentSchema.shape.updatedAt.nullable(),
	})
	.strict()
	.superRefine((value, ctx) => {
		const target = value.target;
		const expectedKey = target ? `${target.type}:${target.id}` : `new:${value.kind}`;
		if (
			!new RegExp(`^${value.sessionId}:${value.kind}:\\d+$`).test(value.id) ||
			value.documentKey !== expectedKey ||
			(value.kind === 'template' && target && target.type !== 'template') ||
			(value.kind === 'template' &&
				((!target && value.baseline) ||
					value.editable.sourceArticleId !== null ||
					value.editable.sourceArticleRevision !== null ||
					target?.sourceArticleId != null ||
					target?.sourceArticleRevision != null ||
					value.baseline?.sourceArticleId != null ||
					value.baseline?.sourceArticleRevision != null)) ||
					(value.kind === 'article' && target?.type === 'template') ||
					(target && !value.baseline) ||
					(target?.type === 'article-draft' &&
						(target.sourceArticleId !== value.editable.sourceArticleId ||
							target.sourceArticleRevision !== value.editable.sourceArticleRevision)) ||
							(target &&
								(target.sourceArticleId === null) !== (target.sourceArticleRevision === null))
		) {
			ctx.addIssue({ code: 'custom', message: '恢复快照的文档、来源或编辑会话不一致。' });
		}
	});
export type RecoverySnapshot = Omit<z.infer<typeof recoverySchema>, 'pendingImages'> & {
	pendingImages?: z.infer<typeof recoverySchema>['pendingImages'];
};

export function parseRecovery(value: unknown): RecoverySnapshot {
	return recoverySchema.parse(value);
}
