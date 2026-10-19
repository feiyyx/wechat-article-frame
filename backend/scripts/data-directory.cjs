const fs = require('node:fs');
const { randomUUID } = require('node:crypto');
const path = require('node:path');

// Only create missing directories. Existing documents and ownership are never changed.
function initializeDataDirectory(directory) {
	const root = path.resolve(directory);
	for (const name of ['', 'articles', 'drafts', 'templates', 'images', 'logs', 'run']) {
		const target = path.join(root, name);
		let probe;
		try {
			try {
				fs.mkdirSync(target, { recursive: name === '', mode: 0o750 });
			} catch (error) {
				if (error.code !== 'EEXIST') {
					throw error;
				}
			}
			const info = fs.lstatSync(target);
			if (info.isSymbolicLink() || !info.isDirectory()) {
				throw new Error('必须是实际目录，不能是文件或符号链接');
			}
			fs.accessSync(target, fs.constants.R_OK | fs.constants.W_OK | fs.constants.X_OK);
			probe = path.join(target, `.write-check-${randomUUID()}`);
			fs.mkdirSync(probe, { mode: 0o700 });
			const staged = path.join(probe, 'staged');
			fs.writeFileSync(staged, 'write-check', { flag: 'wx', mode: 0o600 });
			fs.linkSync(staged, path.join(probe, 'published'));
			fs.renameSync(staged, path.join(probe, 'replaced'));
			fs.readFileSync(path.join(probe, 'published'));
		} catch (cause) {
			const identity =
				typeof process.getuid === 'function'
					? `UID/GID ${process.getuid()}/${process.getgid()}`
					: '当前运行用户';
			throw new Error(
				`DATA_DIR 无法使用：${target}（${identity}；${cause.code ?? cause.message}）。` +
				'请检查挂载不是只读，并让运行用户对该目录具有读取、写入和进入权限；不会自动修改所有者或覆盖已有数据。',
				{ cause },
			);
		} finally {
			if (probe && fs.existsSync(probe)) {
				fs.rmSync(probe, { recursive: true });
			}
		}
	}
	return root;
}

module.exports = { initializeDataDirectory };
