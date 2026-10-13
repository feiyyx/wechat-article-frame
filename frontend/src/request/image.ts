import { z } from 'zod';
import { imageResourceSchema, imageUrl } from '../../../backend/app/lib/image-resource';
import { readResponse, requestDocument, csrfToken } from './document';

const uploadedSchema = z
	.object({ resource: imageResourceSchema, url: z.string() })
	.strict()
	.refine((value) => {
		return value.url === imageUrl(value.resource.id);
	});
export async function uploadImage(blob: Blob) {
	return requestDocument(
		async (signal) => {
			const token = await csrfToken(signal);
			return readResponse(
				await fetch('/api/images', {
					method: 'POST',
					credentials: 'same-origin',
					signal,
					headers: {
						'Content-Type': 'application/octet-stream',
						Accept: 'application/json',
						'x-csrf-token': token,
					},
					body: blob,
				}),
			);
		},
		uploadedSchema,
		undefined,
		'图片',
	);
}
