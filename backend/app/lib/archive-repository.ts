import * as files from 'node:fs/promises';
import { constants } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { join, resolve } from 'node:path';
import { ArticleRepository } from './article-repository';
import { TemplateRepository } from './template-repository';
import {
	importedDocumentSchema,
	type ArchiveDocument,
	type ImportedDocument,
} from './archive-document';
import { articleMaxFileBytes } from './article-document';
import { ImageRepository } from './image-repository';
import type { ImageResource } from './image-resource';
import type { UnpackedArchive } from './archive-unpack';
import { ApiError } from './api-error';

export type ArchiveFileSystem = Pick<
	typeof files,
	'mkdir' | 'lstat' | 'open' | 'link' | 'rename' | 'rm' | 'readdir'
>;
function errorCode(error: unknown) {
	return error && typeof error === 'object' && 'code' in error ? String(error.code) : undefined;
}

export class ArchiveRepository {
	readonly directory: string;
	constructor(
		directory: string,
		private readonly io: ArchiveFileSystem = files,
	) {
		this.directory = resolve(directory);
	}
	private async checkedDirectory(path: string, create = false) {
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
				'导入目录包含不安全路径，请检查服务器数据目录。',
			);
		}
	}
	private async root(namespace: string) {
		await this.io.mkdir(this.directory, { recursive: true });
		await this.checkedDirectory(this.directory);
		for (const folder of ['images', namespace, '.staging']) {
			await this.checkedDirectory(join(this.directory, folder), true);
		}
	}
	private async write(path: string, bytes: Buffer | string) {
		const handle = await this.io.open(
			path,
			constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW,
			0o600,
		);
		try {
			await handle.writeFile(bytes);
			await handle.sync();
		} finally {
			await handle.close();
		}
	}
	async restore(
		unpacked: UnpackedArchive,
		normalize: (resources: ImageResource[]) => ArchiveDocument,
	): Promise<ImportedDocument> {
		await this.root(unpacked.document.type === 'template' ? 'templates' : 'articles');
		const stage = join(this.directory, '.staging', `import-${randomUUID()}`);
		await this.io.mkdir(stage);
		const published: string[] = [];
		let complete = false;
		try {
			const prepared: Array<{ resource: ImageResource; image: string; metadata: string }> =
				[];
			const repository = new ImageRepository(this.directory);
			for (const original of unpacked.document.resources) {
				const bytes = unpacked.images.get(original.id);
				if (!bytes) {
					throw new ApiError(
						422,
						'ARCHIVE_INCOMPLETE',
						'文档包缺少图片字节，请重新导出完整文档包。',
					);
				}
				let resource: ImageResource;
				try {
					resource = await repository.prepare(bytes);
				} catch {
					throw new ApiError(
						422,
						'ARCHIVE_INVALID_RESOURCE',
						`包内图片 ${original.id} 无法完整解码或尺寸超限，请重新导出后重试。`,
					);
				}
				if (
					resource.mime !== original.mime ||
					resource.size !== original.size ||
					resource.width !== original.width ||
					resource.height !== original.height ||
					resource.frames !== original.frames
				) {
					throw new ApiError(
						422,
						'ARCHIVE_INVALID_RESOURCE',
						`包内图片 ${original.id} 与格式/大小/尺寸描述不一致，请重新导出后重试。`,
					);
				}
				await this.checkedDirectory(stage);
				const image = join(stage, `${resource.id}.bin`);
				const metadata = join(stage, `${resource.id}.json`);
				await this.write(image, bytes);
				await this.write(metadata, JSON.stringify(resource, null, '\t') + '\n');
				prepared.push({ resource, image, metadata });
			}
			const parsed = importedDocumentSchema.safeParse(
				normalize(
					prepared.map((image) => {
						return image.resource;
					}),
				),
			);
			if (!parsed.success || parsed.data.type !== unpacked.document.type) {
				throw new ApiError(
					422,
					'INVALID_ARCHIVE_DOCUMENT',
					'清理后的正文、元信息或类型不符合原文档格式，请缩小正文并重新导出。',
				);
			}
			const document = parsed.data;
			const source = JSON.stringify(document, null, '\t') + '\n';
			if (Buffer.byteLength(source) > articleMaxFileBytes) {
				throw new ApiError(413, 'DOCUMENT_TOO_LARGE', '导入正文过大，请缩小后重新导出。');
			}
			await this.write(join(stage, `${document.type}.json`), source);
			// No image is visible until all resources and the cleaned document have been staged.
			const ids = new Set(
				document.resources.map((resource) => {
					return resource.id;
				}),
			);
			for (const image of prepared) {
				if (!ids.has(image.resource.id)) {
					continue;
				}
				await this.root(unpacked.document.type === 'template' ? 'templates' : 'articles');
				await this.checkedDirectory(stage);
				for (const [from, destination] of [
					[image.image, join(this.directory, image.resource.path)],
					[image.metadata, join(this.directory, 'images', `${image.resource.id}.json`)],
				] as Array<[string, string]>) {
					await this.io.link(from, destination);
					published.push(destination);
				}
			}
			const saved =
				document.type === 'template'
					? await new TemplateRepository(this.directory, this.io).create(document)
					: await new ArticleRepository(this.directory, this.io).create(document);
			complete = true;
			return saved;
		} finally {
			if (!complete) {
				for (const path of published.reverse()) {
					await this.io.rm(path, { force: true }).catch(() => {
					});
				}
			}
			await this.io.rm(stage, { force: true, recursive: true }).catch(() => {
			});
		}
	}
}
