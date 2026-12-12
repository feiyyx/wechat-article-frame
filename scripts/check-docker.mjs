import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const args = process.argv.slice(2),
	imageOption = args.indexOf('--image');
const image = imageOption < 0 ? 'wechat-article-frame:node26' : args[imageOption + 1];
if (
	!image ||
	args.some((arg, index) => {
		return (
			arg !== '--skip-build' &&
			arg !== '--image' &&
			(imageOption < 0 || index !== imageOption + 1)
		);
	})
) {
	throw new Error('使用 npm run test:docker -- [--skip-build] [--image 镜像名]');
}
const name = `wechat-c25-${randomBytes(6).toString('hex')}`;
function docker(...parts) {
	return execFileSync('docker', parts, {
		cwd: root,
		encoding: 'utf8',
		stdio: ['ignore', 'pipe', 'pipe'],
	}).trim();
}
const wait = async (ms) => {
	return new Promise((resolve) => {
		return setTimeout(resolve, ms);
	});
};
let created = false;
try {
	if (!args.includes('--skip-build')) {
		execFileSync('docker', ['build', '--progress=plain', '-t', image, '.'], {
			cwd: root,
			stdio: 'inherit',
		});
	}
	console.log('启动独立临时容器，自动分配本机端口。');
	docker('run', '--detach', '--name', name, '--publish', '127.0.0.1::7001', image);
	created = true;
	let state;
	const deadline = Date.now() + 90000;
	while (Date.now() < deadline) {
		state = JSON.parse(docker('inspect', '--format', '{{json .State}}', name));
		if (!state.Running) {
			throw new Error('容器提前退出。');
		}
		if (state.Health?.Status === 'healthy') {
			break;
		}
		await wait(1000);
	}
	assert.equal(state.Health?.Status, 'healthy', 'Docker HEALTHCHECK 未通过');
	const ports = JSON.parse(
		docker('inspect', '--format', '{{json .NetworkSettings.Ports}}', name),
	);
	const base = `http://127.0.0.1:${ports['7001/tcp'][0].HostPort}`;
	const index = await fetch(base + '/');
	assert.equal(index.status, 200);
	assert.equal(index.headers.get('cache-control'), 'no-store');
	const html = await index.text();
	assert.match(html, /<div\b[^>]*\bid=(?:"app"|'app'|app)(?:\s|>)/);
	for (const route of [
		'/editor?kind=article',
		'/editor?kind=template',
		'/preview/00000000-0000-4000-8000-000000000001',
		'/templates',
		'/drafts',
		'/articles',
	]) {
		const response = await fetch(base + route, { headers: { Accept: 'text/html' } });
		assert.equal(response.status, 200);
		assert.equal(await response.text(), html);
	}
	const assets = docker(
		'exec',
		name,
		'node',
		'-e',
		"const fs=require('fs'),path=require('path');function list(dir){return fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?list(path.join(dir,e.name)):[path.join(dir,e.name)]);}process.stdout.write(JSON.stringify(list('/app/frontend/dist/assets').map(p=>p.replace('/app/frontend/dist',''))));",
	);
	for (const asset of JSON.parse(assets)) {
		const response = await fetch(base + asset);
		assert.equal(response.status, 200, asset);
		assert.notEqual(response.headers.get('content-type')?.split(';')[0], 'text/html', asset);
		await response.arrayBuffer();
	}
	for (const route of ['/api', '/api/missing', '/api/missing.js']) {
		const response = await fetch(base + route, { headers: { Accept: 'text/html' } });
		assert.equal(response.status, 404);
		assert.equal((await response.json()).error.code, 'NOT_FOUND');
	}
	for (const route of ['/assets/missing.js', '/.env', '/backend/config/config.prod.js']) {
		assert.equal((await fetch(base + route)).status, 404);
	}
	console.log('同源页面、全部前端/TinyMCE 静态资源及 API 404 验证通过。');
	const runtime = JSON.parse(
		docker(
			'exec',
			name,
			'node',
			'-e',
			"const fs=require('fs');const applicationRequire=require('module').createRequire('/app/backend/dist/package.json');const modules={};for(const key of ['egg','sharp','jsdom','webpack','typescript','vue','egg-bin','ts-node']){try{applicationRequire.resolve(key);modules[key]=true;}catch{modules[key]=false;}}const workers=fs.readdirSync('/proc').filter(p=>/^\\d+$/.test(p)&&p!==String(process.pid)).filter(p=>{try{return fs.readFileSync('/proc/'+p+'/cmdline','utf8').includes('/egg-cluster/lib/app_worker.js');}catch{return false;}});process.stdout.write(JSON.stringify({uid:process.getuid(),version:process.versions.node,modules,workers:workers.length,privateFiles:['/app/.git','/app/backend/.env','/app/frontend/.env','/app/backend/test'].filter(p=>fs.existsSync(p))}));",
		),
	);
	assert.equal(runtime.uid, 1000);
	assert.equal(runtime.version, '26.15.0');
	assert.equal(runtime.workers, 1);
	assert.deepEqual(runtime.privateFiles, []);
	for (const key of ['egg', 'sharp', 'jsdom']) {
		assert.equal(runtime.modules[key], true, key);
	}
	for (const key of ['webpack', 'typescript', 'vue', 'egg-bin', 'ts-node']) {
		assert.equal(runtime.modules[key], false, key);
	}
	const auth = await fetch(base + '/api/csrf-token');
	const token = (await auth.json()).data.token;
	const cookie = auth.headers
		.getSetCookie()
		.map((part) => {
			return part.split(';')[0];
		})
		.join('; ');
	const headers = { 'x-csrf-token': token, Cookie: cookie };
	const sharp = createRequire(new URL('../backend/package.json', import.meta.url))('sharp');
	const bytes = await sharp({
		create: {
			width: 40,
			height: 20,
			channels: 4,
			background: '#176b50',
		},
	})
		.png()
		.toBuffer();
	const upload = await fetch(base + '/api/images', {
		method: 'POST',
		headers: { ...headers, 'Content-Type': 'application/octet-stream' },
		body: bytes,
	});
	assert.equal(upload.status, 201);
	const resource = (await upload.json()).data.resource;
	const content = `<h2>容器验收</h2><p><img src="/api/images/${resource.id}"></p>`;
	const article = {
		formatVersion: 1,
		type: 'article',
		name: '容器临时文章',
		title: '',
		author: '',
		summary: '',
		previewDate: null,
		content,
		styleVersion: 1,
		status: 'draft',
		resources: [resource],
	};
	const savedResponse = await fetch(base + '/api/articles', {
		method: 'POST',
		headers: { ...headers, 'Content-Type': 'application/json' },
		body: JSON.stringify(article),
	});
	assert.equal(savedResponse.status, 201);
	const saved = (await savedResponse.json()).data;
	const reopened = await fetch(base + `/api/articles/${saved.id}`);
	assert.equal(reopened.status, 200);
	assert.equal((await reopened.json()).data.content.includes(resource.id), true);
	assert.deepEqual(
		Buffer.from(await (await fetch(base + `/api/images/${resource.id}`)).arrayBuffer()),
		bytes,
	);
	console.log('非 root、单写入 worker、纯生产依赖及原生图片上传/文章保存验证通过。');
	const beforeStop = Date.now();
	docker('stop', '--time', '15', name);
	state = JSON.parse(docker('inspect', '--format', '{{json .State}}', name));
	assert.equal(state.ExitCode, 0);
	assert.equal(state.OOMKilled, false);
	console.log(`SIGTERM 正常停止（${Date.now() - beforeStop} ms），容器退出码 0。`);
	console.log(`镜像验收通过：${image}`);
} catch (error) {
	if (created) {
		try {
			const result = spawnSync('docker', ['logs', '--tail', '100', name], {
				encoding: 'utf8',
			});
			console.error(result.stdout + result.stderr);
		} catch {
			// A failed Docker request may leave no container logs to collect.
		}
	}
	console.error(error.message);
	process.exitCode = 1;
} finally {
	if (created) {
		docker('rm', '--force', '--volumes', name);
	}
}
