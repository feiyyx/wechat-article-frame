const { existsSync } = require('node:fs');
const { randomBytes } = require('node:crypto');
const path = require('node:path');
const { loadEnvFile } = require('node:process');

const root = path.resolve(__dirname, '..');
const envFile = path.join(root, '.env');
if (process.argv[2] === 'dev' && existsSync(envFile)) {
	loadEnvFile(envFile);
}
process.env.DATA_DIR = path.resolve(root, process.env.DATA_DIR ?? '../data');

const port = Number(process.env.PORT ?? 7001);
const hostname = process.env.HOST ?? '127.0.0.1';
if (!Number.isInteger(port) || port < 1 || port > 65535) {
	throw new Error('PORT 必须为 1～65535 的整数。');
}

if (process.argv[2] === 'dev') {
	const packageFile = require.resolve('egg-bin/package.json');
	const bin = path.resolve(path.dirname(packageFile), require(packageFile).bin['egg-bin']);
	process.argv = [
		process.execPath,
		bin,
		'dev',
		`--base=${root}`,
		`--port=${port}`,
		'--workers=1',
	];
	require(bin);
} else if (process.argv[2] === 'start') {
	process.env.NODE_ENV = 'production';
	process.env.EGG_SERVER_ENV = 'prod';
	process.env.APP_KEYS ??= randomBytes(32).toString('hex');
	if (process.env.APP_KEYS.length < 32) {
		throw new Error('生产 APP_KEYS 至少需要 32 个字符，请通过环境变量设置。');
	}
	const baseDir = path.join(root, 'dist');
	if (!existsSync(path.join(baseDir, 'package.json'))) {
		throw new Error('请先执行 npm run build:backend。');
	}
	const publicDirectory = path.resolve(
		process.env.PUBLIC_DIR ?? path.join(root, '../frontend/dist'),
	);
	if (!existsSync(path.join(publicDirectory, 'index.html'))) {
		throw new Error('缺少前端生产产物，请先执行 npm run build。');
	}
	require('./data-directory.cjs').initializeDataDirectory(process.env.DATA_DIR);
	require('egg').startCluster({
		baseDir,
		port,
		hostname,
		workers: 1,
		env: 'prod',
	});
} else {
	throw new Error('使用 npm run dev:backend 或在 backend 工作区执行 npm start。');
}
