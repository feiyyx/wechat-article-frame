import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createServer, request as proxyRequest } from 'node:http';
import {
	mkdtempSync,
	mkdirSync,
	readFileSync,
	writeFileSync,
	openSync,
	closeSync,
	rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const temporary = mkdtempSync(join(tmpdir(), 'wechat-release-'));
const data = join(temporary, 'data');
mkdirSync(data);
const backendPort = 7002;
const port = 8081;
const backendUrl = `http://127.0.0.1:${backendPort}`;
const log = openSync(join(temporary, 'backend.log'), 'a');
let child;
let unavailable = false;
let closing = false;
let restarting = false;
const wait = async (ms) => {
	return new Promise((resolve) => {
		setTimeout(resolve, ms);
	});
};
async function startBackend() {
	child = spawn(process.execPath, ['backend/scripts/run.cjs', 'start'], {
		cwd: root,
		env: {
			...process.env,
			HOST: '127.0.0.1',
			PORT: String(backendPort),
			DATA_DIR: data,
		},
		stdio: ['ignore', log, log],
	});
	for (let i = 0; i < 100; i++) {
		if (child.exitCode !== null) {
			throw new Error(
				'验收后端启动失败：' + readFileSync(join(temporary, 'backend.log'), 'utf8'),
			);
		}
		try {
			if ((await fetch(backendUrl + '/api/health')).ok) {
				return;
			}
		} catch {
			// The owned worker is still starting.
		}
		await wait(100);
	}
	throw new Error('验收后端未能在 10 秒内就绪。');
}
async function stopBackend() {
	if (!child || child.exitCode !== null) {
		return;
	}
	const current = child;
	const ended = new Promise((resolve) => {
		current.once('exit', resolve);
	});
	current.kill('SIGTERM');
	const timeout = setTimeout(() => {
		current.kill('SIGKILL');
	}, 12000);
	try {
		await ended;
	} finally {
		clearTimeout(timeout);
	}
}
async function write(path, body, binary = false) {
	const auth = await fetch(backendUrl + '/api/csrf-token');
	const token = (await auth.json()).data.token;
	const cookie = auth.headers
		.getSetCookie()
		.map((part) => {
			return part.split(';')[0];
		})
		.join('; ');
	const response = await fetch(backendUrl + path, {
		method: 'POST',
		headers: {
			Cookie: cookie,
			'x-csrf-token': token,
			'Content-Type': binary ? 'application/octet-stream' : 'application/json',
		},
		body: binary ? body : JSON.stringify(body),
	});
	assert.equal(response.status, 201, await response.clone().text());
	return (await response.json()).data;
}
const server = createServer(async (req, res) => {
	try {
		if (req.url === '/__release/control' && req.method === 'POST') {
			let action = '';
			for await (const part of req) {
				action += part;
			}
			if (action === 'offline') {
				unavailable = true;
			} else if (action === 'online') {
				unavailable = false;
			} else if (action === 'restart') {
				if (restarting) {
					res.statusCode = 409;
					res.end('QA restart already in progress');
					return;
				}
				restarting = true;
				try {
					await stopBackend();
					await startBackend();
				} finally {
					restarting = false;
				}
			} else {
				throw new Error('未知验收操作');
			}
			res.end('ok');
			return;
		}
		if (req.url?.startsWith('/__release/')) {
			res.setHeader('Content-Type', 'text/html; charset=utf-8');
			res.setHeader('Cache-Control', 'no-store');
			if (req.url === '/__release/source') {
				res.end(
					'<!doctype html><meta charset="utf-8"><title>C27 粘贴源</title><main contenteditable="true" aria-label="复制源"><h2>真实剪贴板验收</h2><p style="color:#176b50;font-size:20px;line-height:1.8">中文正文、<strong>加粗</strong>和颜色应保留。</p><ul><li>第一项</li><li>第二项</li></ul><blockquote>引用内容</blockquote><p><img src="/api/images/' +
					fixture.resources[0].id +
					'" width="320" alt="真实图片"></p><p>末尾检查</p></main>',
				);
			} else {
				res.end(
					readFileSync(
						new URL('./release-check.html', import.meta.url),
						'utf8',
					).replaceAll('__ARTICLE_ID__', fixture.id),
				);
			}
			return;
		}
		if (unavailable && req.url?.startsWith('/api/')) {
			res.statusCode = 503;
			res.setHeader('Content-Type', 'application/json');
			res.end(
				JSON.stringify({
					success: false,
					error: { code: 'QA_OFFLINE', message: '验收：模拟服务暂不可用。' },
				}),
			);
			return;
		}
		const proxy = proxyRequest(
			new URL(req.url, backendUrl),
			{ method: req.method, headers: req.headers },
			(response) => {
				res.writeHead(response.statusCode, response.headers);
				response.pipe(res);
			},
		);
		proxy.on('error', () => {
			res.writeHead(503);
			res.end('Owned QA backend unavailable');
		});
		req.pipe(proxy);
	} catch (error) {
		res.statusCode = 500;
		res.end(error.message);
	}
});
let fixture;
async function close() {
	if (closing) {
		return;
	}
	closing = true;
	server.closeAllConnections();
	server.close();
	await stopBackend();
	closeSync(log);
	rmSync(temporary, { recursive: true, force: true });
}
process.once('SIGINT', () => {
	void close();
});
process.once('SIGTERM', () => {
	void close();
});
try {
	// Acquire the QA port before seeding, so another test instance cannot be reused accidentally.
	await new Promise((resolve, reject) => {
		server.once('error', reject);
		server.listen(port, '127.0.0.1', resolve);
	});
	const reservation = createServer();
	await new Promise((resolve, reject) => {
		reservation.once('error', reject);
		reservation.listen(backendPort, '127.0.0.1', resolve);
	});
	await new Promise((resolve) => {
		reservation.close(resolve);
	});
	await startBackend();
	const sharp = createRequire(new URL('../backend/package.json', import.meta.url))('sharp');
	const resources = [];
	for (let index = 0; index < 30; index++) {
		const bytes = await sharp(randomBytes(1200 * 800 * 3), {
			raw: { width: 1200, height: 800, channels: 3 },
		})
			.jpeg({ quality: 35 })
			.toBuffer();
		assert.ok(bytes.length >= 100 * 1024 && bytes.length <= 300 * 1024);
		resources.push((await write('/api/images', bytes, true)).resource);
	}
	const text = '长文排版保存预览真实图片性能验收';
	const content =
		'<h2>C27 长文首段</h2>' +
		Array.from({ length: 100 }, (_, index) => {
			return (
				`<p>${text.repeat(13)}</p>` +
				(index < 30
					? `<p><img src="/api/images/${resources[index].id}" alt="长文图片 ${index + 1}" width="1200"></p>`
					: '')
			);
		}).join('') +
		'<p>C27 长文末段</p>';
	const input = {
		formatVersion: 1,
		type: 'article',
		name: 'C27 两万汉字与30张真实图片',
		title: '长文性能验收',
		author: '验收样例',
		summary: '',
		previewDate: '2026-10-19',
		content,
		styleVersion: 1,
		status: 'draft',
		resources,
	};
	fixture = await write('/api/articles', input);
	const template = await write('/api/templates', {
		...input,
		type: 'template',
		name: 'C27 绿色页头页尾',
		content: '<h2 style="color:#176b50">模板页头</h2><p>模板示例正文</p><hr><p>模板页尾</p>',
		resources: [],
	});
	writeFileSync(
		join(temporary, 'fixture.json'),
		JSON.stringify({ article: fixture, template }, null, 2),
	);
	console.log(
		JSON.stringify(
			{
				url: `http://127.0.0.1:${port}/__release/check`,
				source: `http://127.0.0.1:${port}/__release/source`,
				article: fixture.id,
				template: template.id,
				data,
				temporary,
				imageBytes: resources.map((item) => {
					return item.size;
				}),
				chineseCharacters: Array.from(content.replace(/<[^>]*>/g, '')).length,
			},
			null,
			2,
		),
	);
	console.log(
		'只使用临时数据。Ctrl+C 停止本次服务并清理临时目录；浏览器测试后先保存需要离开的测试稿。',
	);
} catch (error) {
	console.error(error);
	process.exitCode = 1;
	await close();
}
