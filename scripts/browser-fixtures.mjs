import { randomBytes } from 'node:crypto';
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { createServer } from 'node:net';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as wait } from 'node:timers/promises';
export const root = fileURLToPath(new URL('../', import.meta.url));
export const fromApp = createRequire(join(root, 'backend/package.json'));
export async function sandbox(run) {
	const temp = await fs.mkdtemp(join(tmpdir(), 'waf-smoke-'));
	let browser;
	const children = [];
	async function service(name, dist) {
		const sock = createServer();
		sock.listen(0, '127.0.0.1');
		await once(sock, 'listening');
		const port = sock.address().port;
		await new Promise((r) => {
			return sock.close(r);
		});
		const url = `http://127.0.0.1:${port}`;
		const child = spawn(process.execPath, ['backend/scripts/run.cjs', 'start'], {
			cwd: root,
			env: {
				...process.env,
				DATA_DIR: join(temp, name),
				HOST: '127.0.0.1',
				PORT: String(port),
				...(dist ? { PUBLIC_DIR: dist } : {}),
			},
			stdio: ['ignore', 'pipe', 'pipe'],
		});
		children.push(child);
		let log = '';
		child.stdout.on('data', (v) => {
			log = (log + v).slice(-4096);
		});
		child.stderr.on('data', (v) => {
			log = (log + v).slice(-4096);
		});
		for (let i = 0; i < 160; i++) {
			if (child.exitCode !== null) {
				break;
			}
			try {
				if ((await fetch(url + '/api/health')).ok) {
					return url;
				}
			} catch {
				// The owned test server may still be starting.
			}
			await wait(100);
		}
		console.error(log.slice(-2100));
		throw new Error('临时测试服务启动失败。');
	}
	try {
		browser = await chromium.launch({ channel: 'chrome', headless: true });
		console.log('Chrome', browser.version());
		const url = await service('source');
		const context = await browser.newContext({
			acceptDownloads: true,
			viewport: { width: 1480, height: 1000 },
			permissions: ['clipboard-read', 'clipboard-write'],
		});
		const page = await context.newPage();
		page.setDefaultTimeout(18000);
		page.on('pageerror', (err) => {
			return console.log('Page error:', err.message);
		});
		await run({
			page,
			context,
			browser,
			temp,
			url,
			service,
		});
	} finally {
		await browser?.close();
		for (const child of children) {
			if (child.exitCode === null && child.signalCode === null) {
				const exited = once(child, 'exit');
				child.kill('SIGTERM');
				await exited;
			}
		}
		await fs.rm(temp, { recursive: true, force: true });
	}
}
export async function write(url, endpoint, value) {
	const auth = await fetch(url + '/api/csrf-token');
	const csrf = (await auth.json()).data.token;
	const cookie = auth.headers
		.getSetCookie()
		.map((v) => {
			return v.split(';')[0];
		})
		.join('; ');
	const binary = Buffer.isBuffer(value);
	const result = await fetch(url + endpoint, {
		method: 'POST',
		headers: {
			Cookie: cookie,
			'x-csrf-token': csrf,
			'Content-Type': binary ? 'application/octet-stream' : 'application/json',
		},
		body: binary ? value : JSON.stringify(value),
	});
	const body = await result.json();
	assert.ok(result.ok, JSON.stringify(body).slice(0, 500));
	return body.data;
}
export async function fixtures(url, number = 8) {
	const images = [];
	for (let n = 0; n < number; n++) {
		const bytes =
			number === 30
				? await fromApp('sharp')(randomBytes(1200 * 800 * 3), {
						raw: { width: 1200, height: 800, channels: 3 },
					})
						.jpeg({ quality: 35 })
						.toBuffer()
				: await fromApp('sharp')({
						create: {
							width: 120,
							height: 60,
							channels: 3,
							background: { r: (17 + n * 32) % 255, g: 130, b: (198 + n * 15) % 255 },
						},
					})
						.png()
						.toBuffer();
		images.push({ ...(await write(url, '/api/images', bytes)), bytes });
	}
	return images;
}
