const assert = require('node:assert/strict');
const { describe, before, it } = require('mocha');
const { zipSync } = require('fflate');
const { randomUUID } = require('node:crypto');
const { archiveFixture, mutateArchive, zipRecords } = require('../helpers/archive.cjs');
const { unpackArchive } = require('../../dist/app/lib/archive-unpack');
const { inspectArchiveZip, inflateArchiveEntry } = require('../../dist/app/lib/archive-zip');

describe('bounded portable archive decoding', () => {
	let fixture;
	before(async () => {
		fixture = await archiveFixture();
	});
	it('decodes an exported v1 package, resolves only declared image bytes and retains external dependencies', async () => {
		const unpacked = await unpackArchive(fixture.archive);
		assert.equal(unpacked.document.name, fixture.document.name);
		assert.equal(unpacked.document.resources.length, 1);
		assert.match(unpacked.document.content, /src="images\//);
		assert.deepEqual(unpacked.images.get(fixture.resource.id), fixture.bytes);
	});
	for (const path of ['../a/x.txt', '/README.tx', 'a\\bcdefghi', '%2e%2e/aaa']) {
		it(`rejects untrusted extraction path ${path} before inflation`, async () => {
			const bytes = Buffer.from(fixture.archive);
			const entry = zipRecords(bytes).find((item) => {
				return item.path === 'README.txt';
			});
			assert.equal(path.length, 'README.txt'.length);
			bytes.write(path, entry.central + 46, 'ascii');
			bytes.write(path, entry.local + 30, 'ascii');
			assert.throws(
				() => {
					inspectArchiveZip(bytes);
				},
				{ code: 'ARCHIVE_INVALID_PATH' },
			);
		});
	}
	it('rejects duplicate file names instead of silently replacing the first record', () => {
		const bytes = Buffer.from(fixture.archive);
		const entry = zipRecords(bytes).find((item) => {
			return item.path === 'styles.css';
		});
		bytes.write('README.txt', entry.central + 46);
		bytes.write('README.txt', entry.local + 30);
		assert.throws(
			() => {
				inspectArchiveZip(bytes);
			},
			{ code: 'INVALID_ARCHIVE' },
		);
	});
	for (const attributes of [0xa1ff0000, 0x10, 0x41ff0000]) {
		it(`refuses non-file ZIP attributes ${attributes}`, () => {
			const bytes = Buffer.from(fixture.archive);
			const entry = zipRecords(bytes)[0];
			bytes.writeUInt32LE(attributes, entry.central + 38);
			assert.throws(
				() => {
					inspectArchiveZip(bytes);
				},
				{ code: 'INVALID_ARCHIVE' },
			);
		});
	}
	it('rejects encryption, unsupported compression, ZIP64 and multiple-disk envelopes', () => {
		for (const mutate of [
			(bytes, entry) => {
				bytes.writeUInt16LE(1, entry.central + 8);
				bytes.writeUInt16LE(1, entry.local + 6);
			},
			(bytes, entry) => {
				bytes.writeUInt16LE(12, entry.central + 10);
			},
			(bytes) => {
				bytes.writeUInt16LE(0xffff, bytes.length - 12);
			},
			(bytes) => {
				bytes.writeUInt16LE(1, bytes.length - 18);
			},
		]) {
			const bytes = Buffer.from(fixture.archive);
			mutate(bytes, zipRecords(bytes)[0]);
			assert.throws(
				() => {
					inspectArchiveZip(bytes);
				},
				{ code: 'ARCHIVE_UNSUPPORTED_ZIP' },
			);
		}
	});
	it('rejects mismatched local headers, overlapping offsets and truncated archive records', () => {
		const localMismatch = Buffer.from(fixture.archive);
		const first = zipRecords(localMismatch)[0];
		localMismatch.writeUInt32LE(1, first.local + 22);
		assert.throws(
			() => {
				inspectArchiveZip(localMismatch);
			},
			{ code: 'INVALID_ARCHIVE' },
		);
		const overlap = Buffer.from(fixture.archive);
		const records = zipRecords(overlap);
		overlap.writeUInt32LE(records[0].local, records[1].central + 42);
		assert.throws(
			() => {
				inspectArchiveZip(overlap);
			},
			{ code: 'INVALID_ARCHIVE' },
		);
		assert.throws(
			() => {
				inspectArchiveZip(fixture.archive.subarray(0, fixture.archive.length - 1));
			},
			{ code: 'INVALID_ARCHIVE' },
		);
	});
	it('rejects declared excessive per-file and aggregate sizes before decompressing', () => {
		const bytes = Buffer.from(fixture.archive);
		const entry = zipRecords(bytes).find((item) => {
			return item.path === fixture.resource.path;
		});
		bytes.writeUInt32LE(10 * 1024 * 1024 + 1, entry.central + 24);
		bytes.writeUInt32LE(10 * 1024 * 1024 + 1, entry.local + 22);
		assert.throws(
			() => {
				inspectArchiveZip(bytes);
			},
			{ code: 'ARCHIVE_TOO_LARGE' },
		);
		const files = {
			'manifest.json': Buffer.from('{}'),
			'article.json': Buffer.from('{}'),
			'styles.css': Buffer.from('a'),
			'preview.html': Buffer.from('a'),
			'README.txt': Buffer.from('a'),
		};
		for (let count = 0; count < 14; count++) {
			files[`images/${randomUUID()}.png`] = Buffer.from('compressible');
		}
		const total = Buffer.from(zipSync(files));
		for (const image of zipRecords(total).filter((item) => {
			return item.path.startsWith('images/');
		})) {
			total.writeUInt32LE(10 * 1024 * 1024, image.central + 24);
			total.writeUInt32LE(10 * 1024 * 1024, image.local + 22);
		}
		assert.throws(
			() => {
				inspectArchiveZip(total);
			},
			{ code: 'ARCHIVE_TOO_LARGE' },
		);
	});
	it('bounds actual deflate output independently from a forged declared size and refuses trailing compressed bytes', async () => {
		const entry = inspectArchiveZip(fixture.archive).get('article.json');
		await assert.rejects(inflateArchiveEntry({ ...entry, size: 1 }), {
			code: 'ARCHIVE_TOO_LARGE',
		});
		await assert.rejects(
			inflateArchiveEntry({
				...entry,
				bytes: Buffer.concat([entry.bytes, Buffer.from('trailing')]),
			}),
			{ code: 'INVALID_ARCHIVE' },
		);
	});
	it('checks ZIP CRC as well as manifest hashes', async () => {
		const bytes = Buffer.from(fixture.archive);
		const entry = zipRecords(bytes)[0];
		bytes.writeUInt32LE(0, entry.central + 16);
		bytes.writeUInt32LE(0, entry.local + 14);
		await assert.rejects(unpackArchive(bytes), { code: 'INVALID_ARCHIVE' });
		const staleHash = mutateArchive(
			fixture.archive,
			({ document, manifest }) => {
				document.name = '篡改但未更新哈希';
				manifest.files.find((file) => {
					return file.path === manifest.documentPath;
				}).size = Buffer.byteLength(JSON.stringify(document));
			},
			false,
		);
		await assert.rejects(unpackArchive(staleHash), {
			code: 'INVALID_ARCHIVE',
			message: /哈希不一致/,
		});
	});
	for (const change of [
		({ manifest }) => {
			manifest.formatVersion = 2;
		},
		({ document }) => {
			document.formatVersion = 2;
		},
		({ document }) => {
			document.styleVersion = 2;
		},
	]) {
		it('preserves unsupported package/document/style versions as an explicit compatibility error', async () => {
			await assert.rejects(unpackArchive(mutateArchive(fixture.archive, change)), {
				code: 'UNSUPPORTED_ARCHIVE_VERSION',
			});
		});
	}
	it('refuses missing files, wrong roles, unknown fields and cross-type documents', async () => {
		const missing = mutateArchive(fixture.archive, ({ entries }) => {
			delete entries[fixture.resource.path];
		});
		await assert.rejects(unpackArchive(missing), { code: 'ARCHIVE_INCOMPLETE' });
		for (const change of [
			({ manifest }) => {
				manifest.files[0].role = 'image';
			},
			({ document }) => {
				document.sourceArticleId = randomUUID();
			},
			({ document }) => {
				document.type = 'template';
			},
			({ manifest }) => {
				manifest.files.push({ ...manifest.files[0] });
			},
		]) {
			await assert.rejects(unpackArchive(mutateArchive(fixture.archive, change)), {
				code: 'INVALID_ARCHIVE',
			});
		}
	});
	for (const source of [
		'blob:http://localhost/expired',
		'data:image/png;base64,abc=',
		'/api/images/00000000-0000-4000-8000-000000000001',
		'../outside.png',
		'file:///secret.png',
	]) {
		it(`rejects a nonportable image reference ${source}`, async () => {
			const invalid = mutateArchive(fixture.archive, ({ document }) => {
				document.content = `<p><img src="${source}"></p>`;
			});
			await assert.rejects(unpackArchive(invalid), { code: 'ARCHIVE_INVALID_REFERENCE' });
		});
	}
	it('requires the exact document image inventory and declared external dependencies', async () => {
		const mismatch = mutateArchive(fixture.archive, ({ document }) => {
			document.resources[0].size++;
		});
		await assert.rejects(unpackArchive(mismatch), { code: 'INVALID_ARCHIVE' });
		const wrongExternal = mutateArchive(fixture.archive, ({ manifest }) => {
			manifest.externalImages = [];
		});
		await assert.rejects(unpackArchive(wrongExternal), { code: 'INVALID_ARCHIVE' });
	});
});
