import { expect, test } from '@jest/globals';
import { readImageResource } from '../src/request/image';
import { fetchMock } from './setup';

const id = '00000000-0000-4000-8000-000000000621';
const resource = {
	formatVersion: 1,
	type: 'image',
	id,
	path: `images/${id}.png`,
	mime: 'image/png',
	size: 64,
	width: 32,
	height: 24,
	frames: 1,
	createdAt: '2026-10-13T00:00:00.000Z',
};

test('reading an existing stable image retrieves and validates metadata without uploading bytes', async () => {
	fetchMock.mockResolvedValue({
		ok: true,
		json: async () => {
			return { success: true, data: resource };
		},
	});
	await expect(readImageResource(id)).resolves.toEqual(resource);
	expect(fetchMock).toHaveBeenCalledTimes(1);
	expect(fetchMock).toHaveBeenCalledWith(
		`/api/images/${id}/metadata`,
		expect.objectContaining({
			credentials: 'same-origin',
			cache: 'no-store',
		}),
	);
});

test('metadata from another resource cannot be used to certify the requested image', async () => {
	const otherId = '00000000-0000-4000-8000-000000000622';
	fetchMock.mockResolvedValue({
		ok: true,
		json: async () => {
			return {
				success: true,
				data: { ...resource, id: otherId, path: `images/${otherId}.png` },
			};
		},
	});
	await expect(readImageResource(id)).rejects.toThrow('格式不受支持');
});

test('invalid IDs are rejected before interpolating a metadata path', async () => {
	await expect(readImageResource('../private')).rejects.toThrow();
	expect(fetchMock).not.toHaveBeenCalled();
});
