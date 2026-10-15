import { Service } from 'egg';
import { buildArchive, type ArchiveImage } from '../lib/archive-builder';
import type { ArchiveDocument } from '../lib/archive-document';
import type { IncomingMessage } from 'node:http';
import { join } from 'node:path';
import { archiveMaxBytes } from '../lib/archive-policy';
import { unpackArchive } from '../lib/archive-unpack';
import { ArchiveRepository } from '../lib/archive-repository';
import { serialDocumentWrite } from '../lib/document-repository';
import type { ArticleDocument } from '../lib/article-document';
import type { ImageResource } from '../lib/image-resource';
import { ApiError } from '../lib/api-error';

export default class ArchiveService extends Service {
	async restore(
		stream: IncomingMessage,
		project: (source: ArchiveDocument) => (resources: ImageResource[]) => ArticleDocument,
	) {
		return serialDocumentWrite(
			join(this.config.storage.directory, '.staging', 'archive-import'),
			async () => {
				try {
					const chunks: Buffer[] = [];
					let size = 0;
					for await (const chunk of stream) {
						size += chunk.length;
						if (size > archiveMaxBytes) {
							chunks.length = 0;
						} else {
							chunks.push(Buffer.from(chunk));
						}
					}
					if (size > archiveMaxBytes) {
						throw new ApiError(
							413,
							'ARCHIVE_TOO_LARGE',
							'导入文档包上限为 128 MiB，请缩小后重试。',
						);
					}
					const bytes = Buffer.concat(chunks);
					chunks.length = 0;
					const unpacked = await unpackArchive(bytes);
					const normalize = project(unpacked.document);
					return await new ArchiveRepository(this.config.storage.directory).restore(
						unpacked,
						normalize,
					);
				} catch (error) {
					if (error instanceof ApiError) {
						throw error;
					}
					this.ctx.logger.error(error);
					throw new ApiError(
						503,
						'IMPORT_STORAGE_ERROR',
						'导入失败，请检查服务器数据目录权限和磁盘空间后重试。已有文章和当前草稿仍保留。',
					);
				}
			},
		);
	}
	async build(document: ArchiveDocument, images: ArchiveImage[]) {
		return buildArchive(document, images);
	}
}
