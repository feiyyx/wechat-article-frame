import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { writeFile, mkdtemp } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { sandbox, fixtures, fromApp } from './browser-fixtures.mjs';

const { JSDOM } = fromApp('jsdom');
const hash = (bytes) => {
	return createHash('sha256').update(bytes).digest('hex');
};
const steps = ['粘贴', '保存', '重开', '预览', '复制', '导出', '导入', '复核'];
const samples = ['A', 'B', '长文'];
const report = {
	sample: '初始化',
	completed: [],
	stage: '启动',
	remaining: samples,
};
function sample(name, images) {
	const ids =
		name === 'A'
			? [0, 1, 0]
			: name === 'B'
				? [0, 1, 2, 3, 4, 0, 5, 6, 7, 3]
				: images.map((_, i) => {
						return i;
					});
	const tags = ids.map((n) => {
		return `<img src="${images[n].url}" alt="配图${n + 1}">`;
	});
	let html = '<h2>本期内容</h2><p><a href="https://example.org/column">本期链接</a></p>';
	if (name === 'A') {
		html +=
			'<p>教程中用 [图片] 表示插图。</p>' +
			['开篇', '步骤', '结尾']
				.map((title, i) => {
					return `<p>${title}${tags[i]}</p>`;
				})
				.join('');
	} else if (name === 'B') {
		for (const [i, tag] of tags.entries()) {
			if (i === 0 || i === 5) {
				html += '<h2>同名章节</h2>';
			}
			if (i !== 4) {
				html += `<p>正文段落 ${i + 1}${tag}${i === 3 ? tags[4] : ''}</p>`;
			}
		}
	} else {
		for (let i = 0; i < 100; i++) {
			html +=
				`<p>${'长文排版保存预览真实图片性能验收'.repeat(13)}</p>` +
				(tags[i] ? `<p>${tags[i]}</p>` : '');
		}
	}
	return {
		html: html + '<p>末段核对</p>',
		expected: ids.map((n) => {
			return hash(images[n].bytes);
		}),
	};
}
function parse(html) {
	const body = JSDOM.fragment(html);
	return {
		blocks: Array.from(body.querySelectorAll('h2,p'), (node) => {
			return [node.localName, node.textContent.trim(), node.querySelectorAll('img').length];
		}),
		links: Array.from(body.querySelectorAll('a'), (node) => {
			return node.getAttribute('href');
		}),
		images: Array.from(body.querySelectorAll('img'), (node) => {
			return node.getAttribute('src');
		}),
	};
}
function compare(expected, actual, label) {
	for (let i = 0; i < Math.max(expected.length, actual.length); i++) {
		if (JSON.stringify(expected[i]) !== JSON.stringify(actual[i])) {
			throw new Error(`${label}第 ${i + 1} 处不一致`);
		}
	}
}
async function verify(html, base, expected, hashes, swap = false) {
	const parsed = parse(html);
	compare(expected.blocks, parsed.blocks, '段落');
	compare(expected.links, parsed.links, '链接');
	const imageHashes = [];
	for (const src of parsed.images) {
		const image = new URL(src, base);
		assert.equal(image.origin, base);
		const res = await fetch(image);
		assert.ok(res.ok);
		imageHashes.push(hash(new Uint8Array(await res.arrayBuffer())));
	}
	if (swap) {
		[imageHashes[0], imageHashes[1]] = [imageHashes[1], imageHashes[0]];
	}
	compare(hashes, imageHashes, '配图');
}
async function run({ page, url, service }, name) {
	const target = await service('target-' + name);
	const images = await fixtures(url, name === 'A' ? 2 : name === 'B' ? 8 : 30);
	const { html, expected } = sample(name, images);
	const model = parse(html);
	const meta = {
		name: `回归${name}`,
		title: `文章标题${name}`,
		summary: `独立摘要${name}`,
		author: '本地测试',
		previewDate: '2026-12-12',
	};
	function step(index) {
		report.stage = steps[index];
		report.completed = steps.slice(0, index);
		console.log(name, report.stage);
	}
	step(0);
	await page.goto(url + '/editor');
	await page.waitForFunction(() => {
		return globalThis.tinymce?.activeEditor?.initialized;
	});
	await page.locator('.editor-settings>summary').click();
	await page.locator('.article-metadata>summary').click();
	for (const [key, value] of Object.entries({
		'document-title': meta.name,
		'preview-title': meta.title,
		'preview-author': meta.author,
		'article-summary': meta.summary,
		'preview-date': meta.previewDate,
	})) {
		await page.locator(`[name="${key}"]`).fill(value);
	}
	await page.evaluate(async (markup) => {
		const editor = globalThis.tinymce.activeEditor;
		editor.focus();
		editor.selection.select(editor.getBody(), true);
		await globalThis.navigator.clipboard.write([
			new globalThis.ClipboardItem({
				'text/html': new Blob([markup], { type: 'text/html' }),
			}),
		]);
	}, html);
	await page.keyboard.press('ControlOrMeta+v');
	await page.waitForFunction((n) => {
		return globalThis.tinymce.activeEditor.getBody().querySelectorAll('img').length === n;
	}, expected.length);
	const editorHtml = () => {
		return page.evaluate(() => {
			return globalThis.tinymce.activeEditor.getContent();
		});
	};
	await verify(await editorHtml(), url, model, expected);
	step(1);
	const posted = page.waitForResponse((r) => {
		return r.request().method() === 'POST' && r.url() === url + '/api/articles';
	});
	await page.locator('[data-action=save]').click();
	assert.ok((await posted).ok());
	await page.waitForURL(/editor\?.*id=[a-f0-9-]{36}/);
	const id = new URL(page.url()).searchParams.get('id');
	const saved = (await (await fetch(url + '/api/articles/' + id)).json()).data;
	assert.ok(saved);
	await page.waitForURL('**/editor?**id=' + saved.id);
	await verify(saved.content, url, model, expected);
	step(2);
	await page.reload();
	await page.waitForFunction((n) => {
		return (
			globalThis.tinymce?.activeEditor?.initialized &&
			globalThis.tinymce.activeEditor.getBody().querySelectorAll('img').length === n
		);
	}, expected.length);
	await verify(await editorHtml(), url, model, expected);
	step(3);
	const toggle = page.locator('.editor-preview-toggle');
	if ((await toggle.getAttribute('aria-checked')) === 'false') {
		await toggle.click();
	}
	const preview = page.frameLocator('.editor-preview-panel iframe').locator('.article-body');
	await preview.locator('img').first().waitFor({ state: 'attached' });
	await verify(await preview.innerHTML(), url, model, expected);
	step(4);
	const copy = page.locator('.editor-preview-panel .article-copy');
	await copy.getByRole('button', { name: '复制正文', exact: true }).click();
	await copy.locator('.copy-placements').waitFor();
	const formats = await page.evaluate(async () => {
		const [item] = await globalThis.navigator.clipboard.read();
		return Promise.all(
			['text/html', 'text/plain'].map(async (type) => {
				return (await item.getType(type)).text();
			}),
		);
	});
	for (const text of formats) {
		assert.equal(text.match(/\[图片\]/g)?.length, expected.length + (name === 'A' ? 1 : 0));
		assert.doesNotMatch(text, /<img|\/api\/images|独立摘要|本地测试/);
	}
	compare(model.links, parse(formats[0]).links, '剪贴板链接');
	step(5);
	const downloaded = page.waitForEvent('download');
	await page.locator('[data-action=export-package]').click();
	const zip = await (await downloaded).path();
	step(6);
	await page.goto(target + '/articles');
	const upload = page.waitForEvent('filechooser');
	await page.locator('[data-action=import-package]').click();
	await (await upload).setFiles(zip);
	const imported = page.waitForResponse((r) => {
		return r.url() === target + '/api/archives/import';
	});
	await page.locator('[data-action=confirm-import]').click();
	const response = await imported;
	assert.ok(response.ok(), `导入失败，状态码 ${response.status()}`);
	const items = (await (await fetch(target + '/api/articles')).json()).data.articles;
	assert.equal(items.length, 1);
	const data = items[0];
	assert.notEqual(data.id, saved.id);
	step(7);
	const read = await (await fetch(target + '/api/articles/' + data.id)).json();
	for (const [key, value] of Object.entries(meta)) {
		assert.equal(read.data[key], value);
	}
	await verify(
		read.data.content,
		target,
		model,
		expected,
		process.argv.includes('--swap-images'),
	);
	const frame = page.frameLocator('.phone-screen').locator('.article-body');
	await frame.locator('img').first().waitFor({ state: 'attached' });
	await verify(await frame.innerHTML(), target, model, expected);
	report.completed = steps;
	console.log(name, '通过', expected.length, '处配图');
}
try {
	await sandbox(async (tools) => {
		for (const [index, name] of samples.entries()) {
			report.sample = name;
			report.completed = [];
			report.stage = '样稿准备';
			report.remaining = samples.slice(index + 1);
			await run(tools, name);
		}
	});
} catch (error) {
	const directory = await mkdtemp(join(tmpdir(), 'wechat-smoke-failure-'));
	const path = join(directory, 'report.json');
	const message = error.message.split('\n')[0].slice(0, 180);
	await writeFile(
		path,
		JSON.stringify(
			{
				...report,
				unverified: steps.filter((step) => {
					return !report.completed.includes(step);
				}),
				message,
			},
			null,
			2,
		),
	);
	console.error('检查未通过', message, path);
	process.exitCode = 1;
}
