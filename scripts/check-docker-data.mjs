import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import {
	chmodSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const args = process.argv.slice(2);
const option = args.indexOf('--image');
const image = option < 0 ? 'wechat-article-frame:node26' : args[option + 1];
if (
	!image ||
	args.some((arg, index) => {
		return arg !== '--skip-build' && arg !== '--image' && (option < 0 || index !== option + 1);
	})
) {
	throw new Error('使用 npm run test:docker-data -- [--skip-build] [--image 镜像名]');
}
const temporary = mkdtempSync(join(tmpdir(), 'wechat-docker-data-'));
const source = join(temporary, 'source');
const restored = join(temporary, 'restored');
const archive = join(temporary, 'data.tar.gz');
const project = `wechat-c26-${randomBytes(6).toString('hex')}`;
const failureContainer = project + '-failure';
const env = {
	...process.env,
	APP_IMAGE: image,
	DATA_PATH: source,
	HOST_PORT: '0',
	APP_UID: process.platform === 'linux' ? String(process.getuid() || 1000) : '1000',
	APP_GID: process.platform === 'linux' ? String(process.getgid() || 1000) : '1000',
};
// This directory contains disposable fixtures only, including when run by root in CI.
mkdirSync(source, { mode: 0o777 });
chmodSync(source, 0o777);
function docker(...parts) {
	return execFileSync('docker', parts, {
		cwd: root,
		env,
		encoding: 'utf8',
		stdio: ['ignore', 'pipe', 'pipe'],
	}).trim();
}
function compose(...parts) {
	return docker('compose', '--project-name', project, ...parts);
}
const delay = async () => {
	return new Promise((resolve) => {
		setTimeout(resolve, 1000);
	});
};
function state(id) {
	return JSON.parse(docker('inspect', '--format', '{{json .State}}', id));
}
let base;
async function start() {
	compose('up', '--detach', '--no-build', 'app');
	const id = compose('ps', '--quiet', 'app');
	let ready = false;
	const deadline = Date.now() + 90000;
	while (Date.now() < deadline) {
		const current = state(id);
		assert.equal(current.Running, true, '数据容器提前退出');
		if (current.Health?.Status === 'healthy') {
			ready = true;
			break;
		}
		await delay();
	}
	assert.equal(ready, true, '数据容器健康检查超时');
	const ports = JSON.parse(docker('inspect', '--format', '{{json .NetworkSettings.Ports}}', id));
	assert.equal(ports['7001/tcp'][0].HostIp, '127.0.0.1');
	base = `http://127.0.0.1:${ports['7001/tcp'][0].HostPort}`;
	return id;
}
function stopAndRemove() {
	const id = compose('ps', '--quiet', 'app');
	compose('stop', 'app');
	assert.equal(state(id).ExitCode, 0, '数据容器必须正常停止后才能备份');
	assert.equal(state(id).Running, false);
	compose('down');
}
async function request(path, method = 'GET', body, expected = 200) {
	const headers = {};
	if (method !== 'GET') {
		const auth = await fetch(base + '/api/csrf-token');
		headers['x-csrf-token'] = (await auth.json()).data.token;
		headers.Cookie = auth.headers
			.getSetCookie()
			.map((part) => {
				return part.split(';')[0];
			})
			.join('; ');
		headers['Content-Type'] = Buffer.isBuffer(body)
			? 'application/octet-stream'
			: 'application/json';
	}
	const response = await fetch(base + path, {
		method,
		headers,
		body: body === undefined ? undefined : Buffer.isBuffer(body) ? body : JSON.stringify(body),
	});
	const result = await response.json();
	assert.equal(response.status, expected, `${method} ${path}: ${JSON.stringify(result)}`);
	return result.data;
}
function hashes(directory, businessOnly = false, prefix = '') {
	const entries = {};
	for (const item of readdirSync(join(directory, prefix), { withFileTypes: true })) {
		if (businessOnly && prefix === '' && ['logs', 'run'].includes(item.name)) {
			continue;
		}
		const relative = join(prefix, item.name);
		if (item.isDirectory()) {
			Object.assign(entries, hashes(directory, false, relative));
		} else {
			assert.equal(item.isFile(), true, '备份中只应有普通文件或目录');
			entries[relative] = createHash('sha256')
				.update(readFileSync(join(directory, relative)))
				.digest('hex');
		}
	}
	return entries;
}
const records = [];
let resource;
let bytes;
async function verifyDocuments() {
	for (const { namespace, document } of records) {
		const url = `/api/${namespace}/${document.id}`;
		const deleted = document.deletedAt !== null;
		if (deleted) {
			await request(url, 'GET', undefined, 410);
		}
		assert.deepEqual(await request(url + (deleted ? '?deleted=true' : '')), document);
		const listing = await request(`/api/${namespace}` + (deleted ? '?deleted=true' : ''));
		assert.equal(
			listing[namespace].some((entry) => {
				return entry.id === document.id;
			}),
			true,
		);
		assert.equal(listing.issues.length, 0);
	}
	assert.deepEqual(
		Buffer.from(await (await fetch(base + `/api/images/${resource.id}`)).arrayBuffer()),
		bytes,
	);
	assert.deepEqual(await request(`/api/images/${resource.id}/metadata`), resource);
}
async function restoreDeletedRecords() {
	for (const { namespace, document } of records.filter((entry) => {
		return entry.document.deletedAt !== null;
	})) {
		const url = `/api/${namespace}/${document.id}`;
		const revived = {
			...document,
			...(await request(url + '/restore', 'POST', { revision: document.revision })),
		};
		assert.equal(revived.deletedAt, null);
		assert.equal(revived.revision, document.revision + 1);
		assert.equal(revived.content, document.content);
		assert.equal(revived.formatVersion, document.formatVersion);
		assert.deepEqual(revived.resources, document.resources);
		assert.deepEqual(await request(url), revived);
	}
}
try {
	if (!args.includes('--skip-build')) {
		execFileSync('docker', ['compose', '--project-name', project, 'build', 'app'], {
			cwd: root,
			env,
			stdio: 'inherit',
		});
	}
	const config = JSON.parse(compose('config', '--format', 'json')).services.app;
	assert.equal(config.environment.DATA_DIR, '/app/data');
	assert.equal(config.volumes[0].source, source);
	assert.equal(config.volumes[0].target, '/app/data');
	assert.equal(config.volumes[0].bind.create_host_path, false);
	const first = await start();
	const sharp = createRequire(new URL('../backend/package.json', import.meta.url))('sharp');
	bytes = await sharp({
		create: {
			width: 80,
			height: 40,
			channels: 4,
			background: '#176b50',
		},
	})
		.png()
		.toBuffer();
	resource = (await request('/api/images', 'POST', bytes, 201)).resource;
	for (const namespace of ['articles', 'drafts', 'templates']) {
		for (const deleted of [false, true]) {
			const input = {
				formatVersion: 1,
				type:
					namespace === 'drafts'
						? 'article-draft'
						: namespace === 'templates'
							? 'template'
							: 'article',
				name: `C26 ${namespace} ${deleted ? '待恢复' : '正常'}`,
				title: '备份恢复验收',
				author: 'C26',
				summary: '服务器全目录备份',
				previewDate: '2026-10-19',
				content: `<h2>数据卷恢复</h2><p><img src="/api/images/${resource.id}" alt="备份图片"></p>`,
				styleVersion: 1,
				status: 'draft',
				resources: [resource],
			};
			if (namespace === 'drafts') {
				input.sourceArticleId = deleted ? null : records[0].document.id;
				input.sourceArticleRevision = deleted ? null : records[0].document.revision;
			}
			let document = await request(`/api/${namespace}`, 'POST', input, 201);
			if (deleted) {
				document = {
					...document,
					...(await request(`/api/${namespace}/${document.id}`, 'DELETE', {
						revision: document.revision,
					})),
				};
			}
			records.push({ namespace, document });
		}
	}
	// Include an unrelated hidden root file to prove that backup does not cherry-pick known namespaces.
	writeFileSync(join(source, '.backup-proof.json'), '{"formatVersion":1,"preserve":true}\n');
	await verifyDocuments();
	stopAndRemove();
	const original = hashes(source, true);
	const second = await start();
	assert.notEqual(second, first, '必须删除并重建容器');
	await verifyDocuments();
	assert.deepEqual(hashes(source, true), original, '重建不得改写业务文件');
	await restoreDeletedRecords();
	// Re-delete through the API so the backup also exercises deleted records in all namespaces.
	for (const { namespace, document } of records.filter((entry) => {
		return entry.document.deletedAt !== null;
	})) {
		const deleted = await request(`/api/${namespace}/${document.id}`, 'DELETE', {
			revision: document.revision + 1,
		});
		Object.assign(document, deleted);
	}
	stopAndRemove();
	const beforeBackup = hashes(source);
	execFileSync('tar', ['-czf', archive, '-C', source, '.']);
	assert.deepEqual(hashes(source), beforeBackup, '备份不能改动源目录');
	mkdirSync(restored);
	execFileSync('tar', ['-xzf', archive, '-C', restored]);
	assert.deepEqual(hashes(restored), beforeBackup, '恢复必须逐文件字节一致，包括日志/隐藏文件');
	env.DATA_PATH = restored;
	await start();
	await verifyDocuments();
	await restoreDeletedRecords();
	stopAndRemove();
	console.log('Compose 本机绑定挂载、删除/重建容器、三类正常/软删除文档及图片读取和恢复通过。');
	console.log(
		'停止后整目录 tar 备份、新目录恢复、全部文件 SHA-256 及格式/修订/资源描述一致性通过。',
	);
	for (const readonly of [true, false]) {
		// Desktop bind mounts map host permissions; use a native anonymous volume for EACCES.
		const parts = [
			'run',
			'--detach',
			'--name',
			failureContainer,
			'--user',
			readonly ? '1000:1000' : '65534:65534',
		];
		if (readonly) {
			parts.push('--mount', `type=bind,source=${source},target=/app/data,readonly`);
		}
		docker(...parts, image);
		try {
			const deadline = Date.now() + 10000;
			while (state(failureContainer).Running && Date.now() < deadline) {
				await delay();
			}
			const failed = state(failureContainer);
			assert.equal(failed.Running, false, '错误配置应在打开服务端口前拒绝启动');
			assert.notEqual(failed.ExitCode, 0);
			const logs = spawnSync('docker', ['logs', failureContainer], { encoding: 'utf8' });
			assert.match(logs.stdout + logs.stderr, /DATA_DIR 无法使用/);
			assert.match(logs.stdout + logs.stderr, /只读.*读取、写入和进入权限/);
		} finally {
			if (state(failureContainer).Running) {
				docker('stop', '--timeout', '15', failureContainer);
			}
			docker('rm', '--force', '--volumes', failureContainer);
		}
	}
	console.log('只读挂载与运行用户无权限均明确拒绝启动；未执行数据覆盖初始化。');
} catch (error) {
	const logs = spawnSync(
		'docker',
		['compose', '--project-name', project, 'logs', '--tail', '60', 'app'],
		{ cwd: root, env, encoding: 'utf8' },
	);
	console.error(logs.stdout + logs.stderr);
	console.error(error);
	process.exitCode = 1;
} finally {
	const cleanup = spawnSync(
		'docker',
		['compose', '--project-name', project, 'down', '--volumes', '--timeout', '15'],
		{ cwd: root, env, encoding: 'utf8' },
	);
	if (cleanup.status !== 0) {
		console.error(cleanup.stdout + cleanup.stderr);
		process.exitCode = 1;
	} else {
		rmSync(temporary, { recursive: true, force: true });
	}
}
