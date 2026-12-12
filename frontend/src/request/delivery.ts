import type { DeliveryInput } from '../../../backend/app/lib/delivery-document';
import { requestDocument, readResponse, writeDocument } from './document';
function url(id: string) {
	return `/api/articles/${encodeURIComponent(id)}/deliveries`;
}
export async function history(id: string) {
	const { historySchema } = await import('../../../backend/app/lib/delivery-document');
	return requestDocument(
		async (signal) => {
			return readResponse(await fetch(url(id), { signal, cache: 'no-store' }));
		},
		historySchema.refine((value) => {
			return value.items.every((row) => {
				return row.articleId === id;
			});
		}),
		undefined,
		'交稿记录',
	);
}
export async function readDelivery(id: string, key: string) {
	const { deliverySchema } = await import('../../../backend/app/lib/delivery-document');
	return requestDocument(
		async (signal) => {
			return readResponse(
				await fetch(`${url(id)}/${encodeURIComponent(key)}`, { signal, cache: 'no-store' }),
			);
		},
		deliverySchema.refine((row) => {
			return row.article.id === id && row.id === key;
		}),
		undefined,
		'交稿记录',
	);
}
export async function markDelivery(id: string, input: DeliveryInput) {
	const { deliverySchema } = await import('../../../backend/app/lib/delivery-document');
	return requestDocument(
		(signal) => {
			return writeDocument(url(id), 'POST', input, signal);
		},
		deliverySchema.refine((row) => {
			return (
				row.article.id === id &&
				row.article.revision === input.revision &&
				row.method === input.method
			);
		}),
		undefined,
		'交稿记录',
	);
}
