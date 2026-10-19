const assert = require('node:assert/strict');
const fs = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const {
	describe,
	it,
	beforeEach,
	afterEach,
} = require('mocha');
const { initializeDataDirectory } = require('../../scripts/data-directory.cjs');

describe('production data directory initialization', () => {
	let temporary;
	beforeEach(() => {
		temporary = fs.mkdtempSync(join(tmpdir(), 'wechat-data-check-'));
	});
	afterEach(() => {
		fs.rmSync(temporary, { recursive: true, force: true });
	});
	it('creates a missing root and all namespaces without leaving write probes', () => {
		const root = join(temporary, 'new', 'data');
		assert.equal(initializeDataDirectory(root), root);
		assert.deepEqual(fs.readdirSync(root).sort(), [
			'articles',
			'drafts',
			'images',
			'logs',
			'run',
			'templates',
		]);
		for (const entry of fs.readdirSync(root)) {
			assert.deepEqual(fs.readdirSync(join(root, entry)), []);
		}
	});
	it('repeated startup preserves existing file bytes, metadata and directory modes', () => {
		initializeDataDirectory(temporary);
		const directory = join(temporary, 'articles', 'existing');
		fs.mkdirSync(directory, { mode: 0o700 });
		const file = join(directory, 'article.json');
		const content = '{"formatVersion":1,"revision":7,"deletedAt":"2026-10-19"}\n';
		fs.writeFileSync(file, content, { mode: 0o600 });
		const before = fs.statSync(file);
		initializeDataDirectory(temporary);
		initializeDataDirectory(temporary);
		assert.equal(fs.readFileSync(file, 'utf8'), content);
		assert.equal(fs.statSync(file).mtimeMs, before.mtimeMs);
		assert.equal(fs.statSync(file).mode, before.mode);
		assert.equal(fs.statSync(directory).mode & 0o777, 0o700);
	});
	it('rejects a file or symlink in place of the root or a namespace without writing through it', () => {
		for (const name of ['data', 'articles']) {
			const root = name === 'data' ? join(temporary, 'data') : temporary;
			const target = join(temporary, name);
			fs.writeFileSync(target, 'keep');
			assert.throws(() => {
				return initializeDataDirectory(root);
			}, /DATA_DIR 无法使用.*实际目录/);
			assert.equal(fs.readFileSync(target, 'utf8'), 'keep');
			fs.unlinkSync(target);
			const outside = join(temporary, 'outside');
			fs.mkdirSync(outside);
			fs.symlinkSync(outside, target, 'dir');
			assert.throws(() => {
				return initializeDataDirectory(root);
			}, /DATA_DIR 无法使用.*实际目录/);
			assert.deepEqual(fs.readdirSync(outside), []);
			fs.unlinkSync(target);
			fs.rmdirSync(outside);
		}
	});
	it('reports permission failures with a repair hint and leaves existing bytes intact', function () {
		if (process.getuid?.() === 0) {
			this.skip();
		}
		initializeDataDirectory(temporary);
		const images = join(temporary, 'images');
		fs.writeFileSync(join(images, 'keep'), 'unchanged');
		fs.chmodSync(images, 0o500);
		try {
			assert.throws(() => {
				return initializeDataDirectory(temporary);
			}, /DATA_DIR 无法使用.*images.*EACCES.*只读/);
			assert.equal(fs.readFileSync(join(images, 'keep'), 'utf8'), 'unchanged');
		} finally {
			fs.chmodSync(images, 0o700);
		}
	});
});
