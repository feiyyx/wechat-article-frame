const { existsSync } = require('node:fs');
const path = require('node:path');
const { loadEnvFile } = require('node:process');

const root = path.resolve(__dirname, '..');
const envFile = path.join(root, '.env');
if (existsSync(envFile)) {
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
	const baseDir = path.join(root, 'dist');
	if (!existsSync(path.join(baseDir, 'package.json'))) {
		throw new Error('请先执行 npm run build:backend。');
	}
	require('egg').startCluster({
		baseDir,
		port,
		hostname,
		workers: 1,
	});
} else {
	throw new Error('使用 npm run dev:backend 或在 backend 工作区执行 npm start。');
}
