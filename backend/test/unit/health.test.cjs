const assert = require('node:assert/strict');
const { describe, it } = require('mocha');
const HealthBusiness = require('../../dist/app/business/health').default;

function createBusiness(inspect) {
	return new HealthBusiness({ app: { config: {} }, service: { runtime: { inspect } } });
}

describe('health business unit checks', () => {
	it('basic response omits internal runtime details and extra service fields', async () => {
		const business = createBusiness(async () => {
			return {
				checkedAt: '2026-10-08T12:00:00.000Z',
				nodeVersion: 'private-version',
				uptimeSeconds: 42,
				privatePath: '/private/qa-only',
			};
		});
		const result = await business.check('basic');
		assert.equal(result.checkedAt, '2026-10-08T12:00:00.000Z');
		assert.equal(result.runtime, undefined);
		assert.equal(JSON.stringify(result).includes('private-version'), false);
		assert.equal(JSON.stringify(result).includes('/private/qa-only'), false);
	});

	it('service failures reach the API error boundary', async () => {
		const failure = new Error('unit-service-failure');
		const business = createBusiness(async () => {
			throw failure;
		});
		await assert.rejects(
			() => {
				return business.check('basic');
			},
			(error) => {
				return error === failure;
			},
		);
	});
});
