import { expect, test } from '@jest/globals';
import { requestHealth } from '../src/request/health';
import { fetchMock, healthyResponse } from './setup';

test('valid health response is accepted', async () => {
	fetchMock.mockResolvedValue(healthyResponse());
	await expect(requestHealth(new AbortController().signal)).resolves.toBe(
		'2026-10-08T12:00:00.000Z',
	);
});

test.each([
	{
		name: 'HTTP failure',
		response: {
			ok: false,
			json: async () => {
				return {};
			},
		},
	},
	{
		name: 'wrong service',
		response: {
			ok: true,
			json: async () => {
				return {
					success: true,
					data: { service: 'other', status: 'ok', checkedAt: '2026-10-08T12:00:00.000Z' },
				};
			},
		},
	},
	{
		name: 'invalid timestamp',
		response: {
			ok: true,
			json: async () => {
				return {
					success: true,
					data: { service: 'wechat-article-frame', status: 'ok', checkedAt: 'invalid' },
				};
			},
		},
	},
])('$name is not treated as a successful connection', async ({ response }) => {
	fetchMock.mockResolvedValue(response);
	await expect(requestHealth(new AbortController().signal)).rejects.toThrow();
});
