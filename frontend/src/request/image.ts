import { z } from 'zod';
import {
	imageIdSchema,
	imageResourceSchema,
	imageUrl,
} from '../../../backend/app/lib/image-resource';
import { readResponse, requestDocument, csrfToken } from './document';

const uploadedSchema = z
	.object({ resource: imageResourceSchema, url: z.string() })
	.strict()
	.refine((value) => {
		return value.url === imageUrl(value.resource.id);
	});
export async function uploadImage(blob: Blob, externalSignal?: AbortSignal) {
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
		externalSignal,
		'图片',
	);
}

export async function readImageResource(id: string, externalSignal?: AbortSignal) {
	const expected = imageIdSchema.parse(id);
	return requestDocument(
		async (signal) => {
			return readResponse(
				await fetch(`${imageUrl(expected)}/metadata`, {
					signal,
					credentials: 'same-origin',
					cache: 'no-store',
					headers: { Accept: 'application/json' },
				}),
			);
		},
		imageResourceSchema.refine((resource) => {
			return resource.id === expected;
		}),
		externalSignal,
		'图片',
	);
}
