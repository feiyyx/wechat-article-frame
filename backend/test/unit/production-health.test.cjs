const assert = require('node:assert/strict');
const { describe, it } = require('mocha');
const http = require('node:http');
const { spawnSync } = require('node:child_process');
const { resolve } = require('node:path');
const { checkHealth } = require('../../scripts/healthcheck.cjs');
async function withServer(handler, operation) {
	const server = http.createServer(handler);
	await new Promise((resolve) => {
		return server.listen(0, '127.0.0.1', resolve);
	});
	try {
		await operation(server.address().port);
	} finally {
		server.closeAllConnections();
		await new Promise((resolve) => {
			return server.close(resolve);
		});
	}
}
describe('container health and startup checks', () => {
	it('accepts only the expected successful API response', async () => {
		await withServer(
			(_req, res) => {
				res.setHeader('Content-Type', 'application/json');
				res.end(
					JSON.stringify({
						success: true,
						data: { service: 'wechat-article-frame', status: 'ok' },
					}),
				);
			},
			async (port) => {
				await checkHealth({ port });
			},
		);
	});
	it('rejects error statuses, HTML fallback and invalid service states', async () => {
		for (const reply of [
			{ status: 503, body: '{}' },
			{ status: 200, body: '<!doctype html>' },
			{
				status: 200,
				body: JSON.stringify({ success: true, data: { service: 'other', status: 'ok' } }),
			},
			{
				status: 200,
				body: JSON.stringify({
					success: true,
					data: { service: 'wechat-article-frame', status: 'failed' },
				}),
			},
		]) {
			await withServer(
				(_req, res) => {
					res.statusCode = reply.status;
					res.end(reply.body);
				},
				async (port) => {
					await assert.rejects(checkHealth({ port }));
				},
			);
		}
	});
	it('bounds response size and times out an unresponsive service', async () => {
		await withServer(
			(_req, res) => {
				return res.end('x'.repeat(9000));
			},
			async (port) => {
				await assert.rejects(checkHealth({ port }));
			},
		);
		await withServer(
			() => {
			},
			async (port) => {
				await assert.rejects(checkHealth({ port, timeout: 20 }), /timed out/);
			},
		);
	});
	it('fails production startup for invalid ports and short explicit signing keys before opening a listener', () => {
		const runner = resolve(__dirname, '../../scripts/run.cjs');
		for (const env of [{ PORT: '0' }, { PORT: '65536' }, { PORT: '7002', APP_KEYS: 'short' }]) {
			const result = spawnSync(process.execPath, [runner, 'start'], {
				env: { ...process.env, ...env },
				encoding: 'utf8',
			});
			assert.equal(result.status, 1);
			assert.match(result.stderr, /PORT 必须|APP_KEYS 至少/);
		}
	});
});
