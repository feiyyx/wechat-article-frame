import { Service } from 'egg';
import { randomUUID } from 'node:crypto';
import { JSDOM } from 'jsdom';
import type { ArchiveInput } from '../lib/archive-document';
import type { ArchiveImage } from '../lib/archive-builder';
import { persistentArticleContent } from '../lib/article-content';
import { articleInput } from '../lib/article-fields';
import { templateInput } from '../lib/template-fields';
import { imageIdFromUrl } from '../lib/image-resource';
import { cleanArticleUrl } from '../lib/article-html';
import { archiveMaxBytes } from '../lib/archive-policy';
import { ApiError } from '../lib/api-error';
import type { IncomingMessage } from 'node:http';
import { createArticleHtmlCleaner } from '../lib/article-html';
import { imageUrl, imageIdFromUrl as imageId } from '../lib/image-policy';

export default class ArchiveBusiness extends Service {
	async restore(stream: IncomingMessage) {
		return this.service.archive.restore(stream, (source) => {
			const input: ArchiveInput =
				source.type === 'template'
					? templateInput({ ...source, type: 'template' })
					: articleInput({ ...source, type: 'article' });
			return (resources) => {
				const dom = new JSDOM('');
				try {
					const body = dom.window.document.createElement('template');
					body.innerHTML = input.content;
					const paths = new Map(
						source.resources.map((resource, index) => {
							return [resource.path, resources[index]!];
						}),
					);
					for (const image of body.content.querySelectorAll('img')) {
						const resource = paths.get(
							cleanArticleUrl(image.getAttribute('src') ?? '', true),
						);
						if (resource) {
							image.setAttribute('src', imageUrl(resource.id));
						}
					}
					const cleaned = createArticleHtmlCleaner(dom.window)(body.innerHTML).html;
					body.innerHTML = cleaned;
					const referenced = new Set(
						Array.from(body.content.querySelectorAll('img'), (image) => {
							return imageId(image.getAttribute('src') ?? '');
						}),
					);
					const used = resources.filter((resource) => {
						return referenced.has(resource.id);
					});
					const now = new Date().toISOString();
					return {
						...input,
						content: persistentArticleContent(cleaned, used),
						resources: used,
						id: randomUUID(),
						deletedAt: null,
						revision: 1,
						createdAt: now,
						updatedAt: now,
					};
				} finally {
					dom.window.close();
				}
			};
		});
	}
	async savedTemplate(id: string, deleted: boolean) {
		const document = await this.ctx.business.template.read(id, deleted);
		return this.current(templateInput(document));
	}
	async saved(id: string, deleted: boolean) {
		const document = await this.ctx.business.article.read(id, deleted);
		return this.current(articleInput(document));
	}
	async current(input: ArchiveInput) {
		const dom = new JSDOM('');
		let content: string;
		let resources: ArchiveInput['resources'];
		try {
			const body = dom.window.document.createElement('template');
			body.innerHTML = input.content;
			const ids = new Set(
				Array.from(body.content.querySelectorAll('img'), (image) => {
					return imageIdFromUrl(cleanArticleUrl(image.getAttribute('src') ?? '', true));
				}),
			);
			resources = input.resources.filter((resource) => {
				return ids.has(resource.id);
			});
			content = persistentArticleContent(input.content, resources);
		} finally {
			dom.window.close();
		}
		if (
			resources.reduce((sum, resource) => {
				return sum + resource.size;
			}, 0) > archiveMaxBytes
		) {
			throw new ApiError(
				413,
				'ARCHIVE_TOO_LARGE',
				'文档包总大小上限为 128 MiB，请减少图片后重试，或仅下载正文 HTML。',
			);
		}
		const images: ArchiveImage[] = [];
		const missing: Array<{ id: string; code: string }> = [];
		for (const resource of resources) {
			try {
				const image = await this.service.image.read(resource.id, true);
				if (JSON.stringify(image.resource) !== JSON.stringify(resource)) {
					throw new ApiError(422, 'INVALID_IMAGE_RESOURCE', '图片描述不一致。');
				}
				images.push(image);
			} catch (error) {
				missing.push({
					id: resource.id,
					code: error instanceof ApiError ? error.code : 'IMAGE_STORAGE_ERROR',
				});
			}
		}
		if (missing.length) {
			throw new ApiError(
				422,
				'ARCHIVE_INCOMPLETE',
				`有 ${missing.length} 个本地图片资源缺失或无法读取，未生成完整文档包。请重试或替换图片；也可仅下载正文 HTML（不含图片文件）。缺失资源：${missing
					.map((item) => {
						return item.id;
					})
					.join('、')}`,
				{ missing },
			);
		}
		const now = new Date().toISOString();
		return this.service.archive.build(
			{
				...input,
				content,
				resources,
				id: randomUUID(),
				revision: 1,
				deletedAt: null,
				createdAt: now,
				updatedAt: now,
			},
			images,
		);
	}
}
