import * as files from 'node:fs/promises';
import { constants } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { join, resolve } from 'node:path';
import sharp from 'sharp';
import { ApiError } from './api-error';
import {
	imageIdSchema,
	imageLimits,
	imageResourceSchema,
	type ImageResource,
} from './image-resource';
import { inspectImageHeader } from './image-header';

export type ImageFileSystem = Pick<typeof files, 'mkdir' | 'lstat' | 'open' | 'link' | 'rm'>;
function errorCode(error: unknown): string | undefined {
	return error && typeof error === 'object' && 'code' in error ? String(error.code) : undefined;
}
export class ImageRepository {
	readonly directory: string;
	constructor(
		directory: string,
		private readonly io: ImageFileSystem = files,
	) {
		this.directory = resolve(directory);
	}
	private async directoryAt(path: string, create = false) {
		if (create) {
			try {
				await this.io.mkdir(path);
			} catch (error) {
				if (errorCode(error) !== 'EEXIST') {
					throw error;
				}
			}
		}
		const stat = await this.io.lstat(path);
		if (!stat.isDirectory() || stat.isSymbolicLink()) {
			throw new ApiError(
				503,
				'STORAGE_UNSAFE_PATH',
				'图片目录包含不安全路径，请检查数据配置。',
			);
		}
	}
	private async root(create = false) {
		if (create) {
			await this.io.mkdir(this.directory, { recursive: true });
		}
		await this.directoryAt(this.directory);
		await this.directoryAt(join(this.directory, 'images'), create);
	}
	private async write(path: string, data: Buffer | string) {
		const handle = await this.io.open(
			path,
			constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW,
			0o600,
		);
		try {
			await handle.writeFile(data);
			await handle.sync();
		} finally {
			await handle.close();
		}
	}
	private async readFile(path: string, limit: number) {
		const stat = await this.io.lstat(path);
		if (!stat.isFile() || stat.isSymbolicLink()) {
			throw new ApiError(503, 'STORAGE_UNSAFE_PATH', '图片资源不是安全的普通文件。');
		}
		const handle = await this.io.open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
		try {
			const opened = await handle.stat();
			if (!opened.isFile() || opened.size > limit) {
				throw new ApiError(422, 'INVALID_IMAGE_RESOURCE', '图片资源文件损坏或过大。');
			}
			return await handle.readFile();
		} finally {
			await handle.close();
		}
	}
	private async describe(bytes: Buffer, id: string): Promise<ImageResource> {
		try {
			const header = inspectImageHeader(bytes);
			const decoder = sharp(bytes, {
				animated: true,
				limitInputPixels: imageLimits.pixels,
				failOn: 'warning',
			});
			const meta = await decoder.metadata();
			if (meta.format !== header.format) {
				throw new Error('图片格式无法确认。');
			}
			const resource = imageResourceSchema.parse({
				formatVersion: 1,
				type: 'image',
				id,
				path: `images/${id}.${meta.format === 'jpeg' ? 'jpg' : meta.format}`,
				mime: header.mime,
				size: bytes.length,
				width: meta.autoOrient?.width ?? meta.width,
				height: meta.pageHeight ?? meta.autoOrient?.height ?? meta.height,
				frames: meta.pages ?? 1,
				createdAt: new Date().toISOString(),
			});
			// Bound decoded dimensions and all frames before allocating pixel buffers.
			// metadata only inspects headers; stats then decodes every accepted frame.
			await decoder.stats();
			return resource;
		} catch (error) {
			throw new ApiError(
				422,
				'INVALID_IMAGE',
				error instanceof Error && error.message.includes('APNG')
					? error.message
					: '图片解码失败、格式不受支持或尺寸超限，请选择完整的 JPEG、PNG、WebP、GIF 文件。',
			);
		}
	}
	async prepare(bytes: Buffer): Promise<ImageResource> {
		if (!bytes.length || bytes.length > imageLimits.outputBytes) {
			throw new ApiError(
				413,
				'IMAGE_TOO_LARGE',
				'图片须为 1 字节～10 MiB，请使用完整的已优化图片。',
			);
		}
		return this.describe(bytes, randomUUID());
	}
	async upload(bytes: Buffer): Promise<ImageResource> {
		if (!bytes.length || bytes.length > imageLimits.outputBytes) {
			throw new ApiError(
				413,
				'IMAGE_TOO_LARGE',
				'上传图片须为 1 字节～10 MiB，请压缩后重试。',
			);
		}
		await this.root(true);
		await this.directoryAt(join(this.directory, '.staging'), true);
		const id = randomUUID();
		const stage = join(this.directory, '.staging', `image-${id}`);
		// A staging UUID is exclusive too, even if stale files already exist.
		await this.io.mkdir(stage);
		let published = false;
		let binaryPath = '';
		try {
			await this.write(join(stage, 'image'), bytes);
			const resource = await this.describe(bytes, id);
			await this.write(
				join(stage, 'resource.json'),
				JSON.stringify(resource, null, '\t') + '\n',
			);
			await this.root();
			await this.directoryAt(join(this.directory, '.staging'));
			await this.directoryAt(stage);
			// Exclusive links never replace a resource. Metadata is the final visibility marker.
			const destination = join(this.directory, resource.path);
			await this.io.link(join(stage, 'image'), destination);
			binaryPath = destination;
			await this.io.link(
				join(stage, 'resource.json'),
				join(this.directory, 'images', `${id}.json`),
			);
			published = true;
			return resource;
		} finally {
			// Cleanup failure must not turn a completed publication into a failed upload,
			// or conceal the original error. An orphan without metadata stays unreadable.
			if (!published && binaryPath) {
				await this.io.rm(binaryPath, { force: true }).catch(() => {
				});
			}
			await this.io.rm(stage, { recursive: true, force: true }).catch(() => {
			});
		}
	}
	async read(value: string, verify = false) {
		const parsed = imageIdSchema.safeParse(value);
		if (!parsed.success) {
			throw new ApiError(400, 'INVALID_PARAMETER', '图片资源 ID 不正确。');
		}
		const id = parsed.data;
		try {
			await this.root();
			const metadata = await this.readFile(
				join(this.directory, 'images', `${id}.json`),
				4096,
			);
			let resource: ImageResource;
			try {
				resource = imageResourceSchema.parse(JSON.parse(metadata.toString('utf8')));
			} catch {
				throw new ApiError(
					422,
					'INVALID_IMAGE_RESOURCE',
					'图片资源描述损坏或版本不受支持，请检查备份。',
				);
			}
			if (resource.id !== id) {
				throw new ApiError(422, 'INVALID_IMAGE_RESOURCE', '图片资源 ID 不一致。');
			}
			const bytes = await this.readFile(
				join(this.directory, resource.path),
				imageLimits.outputBytes,
			);
			if (bytes.length !== resource.size) {
				throw new ApiError(422, 'INVALID_IMAGE_RESOURCE', '图片资源不完整，请检查备份。');
			}
			if (verify) {
				const decoded = await this.describe(bytes, id);
				if (
					JSON.stringify({ ...decoded, createdAt: resource.createdAt }) !==
					JSON.stringify(resource)
				) {
					throw new ApiError(
						422,
						'INVALID_IMAGE_RESOURCE',
						'图片实际格式或尺寸与资源描述不一致。',
					);
				}
			}
			return { resource, bytes };
		} catch (error) {
			if (errorCode(error) === 'ENOENT') {
				throw new ApiError(404, 'IMAGE_NOT_FOUND', '图片资源不存在或尚未完成上传。');
			}
			throw error;
		}
	}
	async validate(resources: ImageResource[], verify = false) {
		for (const resource of resources) {
			const stored = (await this.read(resource.id, verify)).resource;
			if (JSON.stringify(stored) !== JSON.stringify(resource)) {
				throw new ApiError(
					422,
					'INVALID_IMAGE_RESOURCE',
					'图片清单与服务器资源描述不一致，请重新上传或打开文档。',
				);
			}
		}
	}
}
