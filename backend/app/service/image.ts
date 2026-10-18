import { Service } from 'egg';
import type { IncomingMessage } from 'node:http';
import { ImageRepository } from '../lib/image-repository';
import { imageLimits, type ImageResource } from '../lib/image-resource';
import { ApiError } from '../lib/api-error';

export default class ImageService extends Service {
	private async storage<T>(operation: (repository: ImageRepository) => Promise<T>) {
		try {
			return await operation(new ImageRepository(this.config.storage.directory));
		} catch (error) {
			if (error instanceof ApiError) {
				throw error;
			}
			this.ctx.logger.error(error);
			throw new ApiError(
				503,
				'IMAGE_STORAGE_ERROR',
				'图片资源无法读写，请检查数据目录权限和磁盘空间。当前内容和待上传图片仍保留。',
			);
		}
	}
	async upload(stream: IncomingMessage) {
		const chunks: Buffer[] = [];
		let size = 0;
		for await (const chunk of stream) {
			size += chunk.length;
			if (size > imageLimits.outputBytes) {
				// Drain without retaining bytes so the still-sending client receives
				// the structured 413 response instead of a socket reset.
				chunks.length = 0;
			} else {
				chunks.push(Buffer.from(chunk));
			}
		}
		if (size > imageLimits.outputBytes) {
			throw new ApiError(413, 'IMAGE_TOO_LARGE', '图片上传上限为 10 MiB，请压缩后重试。');
		}
		return this.storage((repository) => {
			return repository.upload(Buffer.concat(chunks));
		});
	}
	async read(id: string, verify = false) {
		return this.storage((repository) => {
			return repository.read(id, verify);
		});
	}
	async validate(resources: ImageResource[], verify = false) {
		return this.storage((repository) => {
			return repository.validate(resources, verify);
		});
	}
}
