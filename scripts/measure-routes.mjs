import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { sandbox } from './browser-fixtures.mjs';

// A fresh process also discards TinyMCE and HTTP caches between direct entries.
async function measure(url, route) {
	const browser = await chromium.launch({ channel: 'chrome', headless: true });
	try {
		const page = await browser.newPage({ viewport: { width: 1480, height: 1000 } });
		page.setDefaultTimeout(16000);
		const completed = [];
		page.on('requestfinished', (request) => {
			completed.push(request);
		});
		await page.addInitScript(() => {
			if (globalThis.top !== globalThis) {
				return;
			}
			function ready() {
				const target =
					globalThis.location.pathname === '/'
						? globalThis.document.querySelector(
								'[data-action=new-article]:not(:disabled)',
							)
						: globalThis.tinymce?.activeEditor?.initialized &&
							globalThis.tinymce.activeEditor.getBody()?.isContentEditable;
				if (target) {
					globalThis.readyAt = performance.now();
				} else {
					globalThis.requestAnimationFrame(ready);
				}
			}
			globalThis.requestAnimationFrame(ready);
		});
		await page.goto(url + route, { waitUntil: 'commit' });
		await page.waitForFunction(() => {
			return globalThis.readyAt > 0;
		});
		const timing = await page.evaluate(() => {
			return globalThis.readyAt;
		});
		const requests = completed.slice();
		if (route === '/editor') {
			const body = page.frameLocator('.tox-edit-area iframe').locator('body');
			await body.focus();
			await page.keyboard.insertText('输入验证');
			assert.ok((await body.textContent()).includes('输入验证'));
		} else {
			await page.locator('[data-action=new-article]').click({ trial: true });
		}
		const sizes = await Promise.all(
			requests.map((request) => {
				return request.sizes();
			}),
		);
		return {
			ms: timing,
			requests: sizes.length,
			kib:
				sizes.reduce((total, item) => {
					return total + item.responseHeadersSize + item.responseBodySize;
				}, 0) / 1024,
		};
	} finally {
		await browser.close();
	}
}
function summary(rows, key) {
	const ordered = rows
		.map((row) => {
			return row[key];
		})
		.sort((a, b) => {
			return a - b;
		});
	return {
		median: Number(((ordered[9] + ordered[10]) / 2).toFixed(1)),
		p95: Number(ordered[18].toFixed(1)),
	};
}
await sandbox(async ({ service, url }) => {
	const variants = process.argv.slice(2);
	const targets = [];
	if (!variants.length) {
		targets.push({ name: 'current', url });
	}
	for (const [index, name] of variants.entries()) {
		targets.push({ name, url: await service('variant-' + index, resolve(name)) });
	}
	const series = targets.flatMap((target) => {
		return ['/', '/editor'].map((route) => {
			return { ...target, route, rows: [] };
		});
	});
	for (let round = 0; round < 20; round++) {
		for (let step = 0; step < series.length; step++) {
			const item = series[(round + step) % series.length];
			item.rows.push(await measure(item.url, item.route));
		}
		console.log(`完成 ${round + 1}/20 轮`);
	}
	for (const item of series) {
		console.log(
			JSON.stringify({
				name: item.name,
				route: item.route,
				ms: summary(item.rows, 'ms'),
				requests: summary(item.rows, 'requests'),
				kib: summary(item.rows, 'kib'),
			}),
		);
	}
});
