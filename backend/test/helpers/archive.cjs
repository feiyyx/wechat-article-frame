const { randomUUID, createHash } = require('node:crypto');
const { zipSync, unzipSync } = require('fflate');
const { buildArchive } = require('../../dist/app/lib/archive-builder');
const { ImageRepository } = require('../../dist/app/lib/image-repository');
const { imageBytes } = require('./image.cjs');

async function archiveFixture(options = {}) {
	const bytes =
		options.image === false ? undefined : await imageBytes(options.format || 'png', options);
	const resource = bytes
		? await new ImageRepository('/tmp/archive-fixture-no-files').prepare(bytes)
		: undefined;
	const document = {
		formatVersion: 1,
		type: options.type || 'article',
		id: randomUUID(),
		name: '可迁移文章',
		title: '预览标题',
		summary: '摘要',
		author: '作者',
		previewDate: '2026-10-14',
		content:
			options.content ||
			(resource
				? `<h2 style="color:#176b50">排版标题</h2><p style="text-align:center"><img src="/api/images/${resource.id}" width="240" alt="本地图"></p><p><img src="/api/images/${resource.id}" width="160"></p><p><img src="https://example.com/external.png"></p>`
				: '<p>纯文字正文</p>'),
		styleVersion: 1,
		status: 'draft',
		resources: resource ? [resource] : [],
		deletedAt: null,
		createdAt: '2026-10-10T00:00:00.000Z',
		updatedAt: '2026-10-10T00:00:00.000Z',
		revision: 3,
	};
	const archive = buildArchive(document, resource ? [{ resource, bytes }] : []).bytes;
	return {
		archive,
		document,
		resource,
		bytes,
	};
}
function mutateArchive(archive, change, updateHashes = true) {
	const entries = unzipSync(archive);
	const manifest = JSON.parse(Buffer.from(entries['manifest.json']).toString());
	const document = JSON.parse(Buffer.from(entries[manifest.documentPath]).toString());
	change({ entries, manifest, document });
	entries[manifest.documentPath] = Buffer.from(JSON.stringify(document));
	if (updateHashes) {
		for (const file of manifest.files) {
			if (entries[file.path]) {
				file.size = entries[file.path].length;
				file.sha256 = createHash('sha256').update(entries[file.path]).digest('hex');
			}
		}
	}
	entries['manifest.json'] = Buffer.from(JSON.stringify(manifest));
	return Buffer.from(zipSync(entries));
}
function zipRecords(bytes) {
	const end = bytes.length - 22;
	let cursor = bytes.readUInt32LE(end + 16);
	const records = [];
	for (let index = 0; index < bytes.readUInt16LE(end + 10); index++) {
		const nameLength = bytes.readUInt16LE(cursor + 28);
		const local = bytes.readUInt32LE(cursor + 42);
		const path = bytes.subarray(cursor + 46, cursor + 46 + nameLength).toString();
		records.push({
			path,
			central: cursor,
			local,
			data: local + 30 + bytes.readUInt16LE(local + 26) + bytes.readUInt16LE(local + 28),
		});
		cursor +=
			46 + nameLength + bytes.readUInt16LE(cursor + 30) + bytes.readUInt16LE(cursor + 32);
	}
	return records;
}
module.exports = { archiveFixture, mutateArchive, zipRecords };
