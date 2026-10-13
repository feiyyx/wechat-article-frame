const assert = require('node:assert/strict');
const {
	describe,
	it,
	beforeEach,
	afterEach,
} = require('mocha');
const files = require('node:fs/promises');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { randomUUID } = require('node:crypto');
const { Readable } = require('node:stream');
const { ImageRepository } = require('../../dist/app/lib/image-repository');
const { inspectImageHeader } = require('../../dist/app/lib/image-header');
const {
	imageLimits,
	imageResourceSchema,
	imageResourcesSchema,
	imageUrl,
} = require('../../dist/app/lib/image-resource');
const { persistentArticleContent } = require('../../dist/app/lib/article-content');
const ImageService = require('../../dist/app/service/image').default;
const { imageBytes } = require('../helpers/image.cjs');

describe('immutable image storage', () => {
	let directory;
	let repository;
	beforeEach(async () => {
		directory = await files.mkdtemp(join(tmpdir(), 'wechat-image-storage-'));
		repository = new ImageRepository(directory);
	});
	afterEach(async () => {
		await files.rm(directory, { recursive: true, force: true });
	});
	it('publishes complete immutable UUID resources with genuine metadata and reads them after restart', async () => {
		for (const format of ['png', 'jpeg', 'webp', 'gif']) {
			const bytes = await imageBytes(format);
			const resource = await repository.upload(bytes);
			assert.equal(resource.mime, `image/${format}`);
			assert.equal(resource.width, 48);
			assert.equal(resource.height, 32);
			assert.equal(resource.frames, 1);
			assert.equal(resource.size, bytes.length);
			assert.equal(imageResourceSchema.safeParse(resource).success, true);
			const reopened = await new ImageRepository(directory).read(resource.id);
			assert.deepEqual(reopened.resource, resource);
			assert.deepEqual(reopened.bytes, bytes);
			assert.deepEqual(
				JSON.parse(await files.readFile(join(directory, 'images', `${resource.id}.json`))),
				resource,
			);
		}
		assert.equal((await files.readdir(join(directory, 'images'))).length, 8);
		assert.deepEqual(await files.readdir(join(directory, '.staging')), []);
	});
	it('retains transparent pixels and every GIF/WebP animation frame without re-encoding bytes', async () => {
		for (const format of ['gif', 'webp']) {
			const bytes = await imageBytes(format, { animated: true });
			const header = inspectImageHeader(bytes);
			assert.equal(header.frames, 2);
			assert.equal(header.animated, true);
			const resource = await repository.upload(bytes);
			assert.equal(resource.frames, 2);
			assert.equal(resource.height, 16);
			assert.deepEqual((await repository.read(resource.id)).bytes, bytes);
		}
		for (const format of ['png', 'webp']) {
			assert.equal(inspectImageHeader(await imageBytes(format)).alpha, true);
		}
		assert.equal(inspectImageHeader(await imageBytes('jpeg')).alpha, false);
		assert.equal(inspectImageHeader(await imageBytes('webp', { alpha: false })).alpha, false);
	});
	it('rejects unsupported, spoofed and truncated image data without publishing any partial resource', async () => {
		const png = await imageBytes();
		const broken = [
			Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'),
			Buffer.from('GIF89a'),
			png.subarray(0, 40),
			Buffer.from('not-an-image'),
		];
		for (const bytes of broken) {
			await assert.rejects(repository.upload(bytes), { code: 'INVALID_IMAGE' });
		}
		assert.deepEqual(await files.readdir(join(directory, 'images')), []);
		assert.deepEqual(await files.readdir(join(directory, '.staging')), []);
	});
	it('rejects APNG instead of flattening it and checks dimensions, total pixels and animation frames', async () => {
		const png = await imageBytes();
		const animation = Buffer.alloc(20);
		animation.writeUInt32BE(8, 0);
		animation.write('acTL', 4);
		animation.writeUInt32BE(2, 8);
		const apng = Buffer.concat([png.subarray(0, 33), animation, png.subarray(33)]);
		await assert.rejects(repository.upload(apng), (error) => {
			return error.code === 'INVALID_IMAGE' && error.message.includes('APNG');
		});
		for (const [width, height] of [
			[16385, 1],
			[10000, 10000],
			[0, 12],
		]) {
			const oversized = Buffer.from(png);
			oversized.writeUInt32BE(width, 16);
			oversized.writeUInt32BE(height, 20);
			await assert.rejects(repository.upload(oversized), { code: 'INVALID_IMAGE' });
		}
		const webp = await imageBytes('webp', { animated: true });
		const frameStart = webp.indexOf('ANMF') - 0;
		const frameSize = webp.readUInt32LE(frameStart + 4);
		const frame = webp.subarray(frameStart, frameStart + 8 + frameSize + (frameSize % 2));
		const tooManyFrames = Buffer.concat([webp, ...Array(200).fill(frame)]);
		assert.throws(() => {
			return inspectImageHeader(tooManyFrames);
		}, /200 帧/);
	});
	it('bounds raw request bytes even for chunked requests and rejects empty uploads', async () => {
		await assert.rejects(repository.upload(Buffer.alloc(0)), { code: 'IMAGE_TOO_LARGE' });
		await assert.rejects(repository.upload(Buffer.alloc(imageLimits.outputBytes + 1)), {
			code: 'IMAGE_TOO_LARGE',
		});
		const service = new ImageService({ app: { config: {} } });
		await assert.rejects(
			service.upload(
				Readable.from([Buffer.alloc(imageLimits.outputBytes), Buffer.from('x')]),
			),
			{ code: 'IMAGE_TOO_LARGE' },
		);
	});
	it('does not expose the binary until its metadata is published', async () => {
		const bytes = await imageBytes();
		const checked = new ImageRepository(directory, {
			...files,
			link: async (source, destination) => {
				if (destination.endsWith('.json')) {
					const id = destination.split('/').pop().slice(0, -5);
					await assert.rejects(repository.read(id), { code: 'IMAGE_NOT_FOUND' });
				}
				await files.link(source, destination);
			},
		});
		const resource = await checked.upload(bytes);
		assert.deepEqual((await repository.read(resource.id)).bytes, bytes);
	});
	it('cleans a failed metadata publication, preserving earlier images and the original error', async () => {
		const bytes = await imageBytes();
		const existing = await repository.upload(bytes);
		const failure = new Error('simulated metadata disk failure');
		const failed = new ImageRepository(directory, {
			...files,
			link: async (source, destination) => {
				if (destination.endsWith('.json')) {
					throw failure;
				}
				await files.link(source, destination);
			},
		});
		await assert.rejects(failed.upload(bytes), (error) => {
			return error === failure;
		});
		assert.deepEqual((await repository.read(existing.id)).bytes, bytes);
		assert.equal((await files.readdir(join(directory, 'images'))).length, 2);
		assert.deepEqual(await files.readdir(join(directory, '.staging')), []);
	});
	it('keeps uncommitted orphan bytes unreadable when disk cleanup also fails', async () => {
		const failure = new Error('simulated publication failure');
		const failed = new ImageRepository(directory, {
			...files,
			link: async (source, destination) => {
				if (destination.endsWith('.json')) {
					throw failure;
				}
				await files.link(source, destination);
			},
			rm: async () => {
				throw new Error('simulated cleanup failure');
			},
		});
		await assert.rejects(failed.upload(await imageBytes()), (error) => {
			return error === failure;
		});
		const [orphan] = await files.readdir(join(directory, 'images'));
		await assert.rejects(repository.read(orphan.split('.')[0]), { code: 'IMAGE_NOT_FOUND' });
	});
	it('does not report a completed upload as failed when staging cleanup fails', async () => {
		const strict = new ImageRepository(directory, {
			...files,
			rm: async () => {
				throw new Error('cleanup unavailable');
			},
		});
		const resource = await strict.upload(await imageBytes());
		assert.deepEqual((await repository.read(resource.id)).resource, resource);
	});
	it('rejects invalid IDs, corrupt descriptors and truncated stored bytes without touching them', async () => {
		await assert.rejects(repository.read('../secret'), { code: 'INVALID_PARAMETER' });
		await assert.rejects(repository.read(randomUUID()), { code: 'IMAGE_NOT_FOUND' });
		const resource = await repository.upload(await imageBytes());
		const metadata = join(directory, 'images', `${resource.id}.json`);
		for (const invalid of [
			'{broken',
			JSON.stringify({ ...resource, formatVersion: 2 }),
			JSON.stringify({ ...resource, path: '../../outside.png' }),
		]) {
			await files.writeFile(metadata, invalid);
			await assert.rejects(repository.read(resource.id), { code: 'INVALID_IMAGE_RESOURCE' });
			assert.equal(await files.readFile(metadata, 'utf8'), invalid);
		}
		await files.writeFile(metadata, JSON.stringify(resource));
		await files.writeFile(join(directory, resource.path), 'short');
		await assert.rejects(repository.read(resource.id), { code: 'INVALID_IMAGE_RESOURCE' });
	});
	it('rejects symbolic link aliases for image files, descriptors, staging and the image directory', async () => {
		const bytes = await imageBytes();
		const resource = await repository.upload(bytes);
		const outside = join(directory, 'outside');
		await files.mkdir(outside);
		await files.writeFile(join(outside, 'image.png'), bytes);
		const path = join(directory, resource.path);
		await files.rm(path);
		await files.symlink(join(outside, 'image.png'), path);
		await assert.rejects(repository.read(resource.id), { code: 'STORAGE_UNSAFE_PATH' });
		const metadata = join(directory, 'images', `${resource.id}.json`);
		await files.rename(metadata, join(outside, 'resource.json'));
		await files.symlink(join(outside, 'resource.json'), metadata);
		await assert.rejects(repository.read(resource.id), { code: 'STORAGE_UNSAFE_PATH' });
		await files.rm(join(directory, '.staging'), { recursive: true });
		await files.symlink(outside, join(directory, '.staging'));
		await assert.rejects(repository.upload(bytes), { code: 'STORAGE_UNSAFE_PATH' });
		await files.rm(join(directory, 'images'), { recursive: true });
		await files.symlink(outside, join(directory, 'images'));
		await assert.rejects(repository.upload(bytes), { code: 'STORAGE_UNSAFE_PATH' });
		assert.deepEqual((await files.readdir(outside)).sort(), ['image.png', 'resource.json']);
	});
	it('matches the exact immutable manifest and requires every local image reference', async () => {
		const resource = await repository.upload(await imageBytes());
		await repository.validate([resource]);
		await assert.rejects(repository.validate([{ ...resource, width: resource.width + 1 }]), {
			code: 'INVALID_IMAGE_RESOURCE',
		});
		assert.equal(imageResourcesSchema.safeParse([resource, resource]).success, false);
		const content = `<p>图片<img src="${imageUrl(resource.id)}"><img src="${imageUrl(resource.id)}"></p>`;
		assert.equal(persistentArticleContent(content, [resource]), content);
		for (const [html, resources] of [
			[content, []],
			['<p>无图</p>', [resource]],
			['<img src="blob:https://example.com/pending">', []],
			[`<svg><image src="${imageUrl(resource.id)}" /></svg>`, [resource]],
			[`<img src="${imageUrl(randomUUID())}">`, [resource]],
		]) {
			assert.throws(
				() => {
					return persistentArticleContent(html, resources);
				},
				{ code: 'IMAGE_NOT_PERSISTED' },
			);
		}
	});
});
