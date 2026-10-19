import { createHash } from 'node:crypto';
import { JSDOM } from 'jsdom';
import { zipSync, type Zippable } from 'fflate';
import { ApiError } from './api-error';
import { articleContentStyle } from './article-style';
import {
	archiveManifestSchema,
	type ArchiveDocument,
	type ArchiveManifest,
} from './archive-document';
import { archiveFormatVersion, archiveMaxBytes, archiveFilename } from './archive-policy';
import { imageIdFromUrl, type ImageResource } from './image-resource';

export interface ArchiveImage {
	resource: ImageResource;
	bytes: Buffer;
}

export function buildArchive(document: ArchiveDocument, images: ArchiveImage[]) {
	const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>');
	try {
		const page = dom.window.document;
		const body = page.createElement('section');
		body.className = 'article-body';
		body.innerHTML = document.content;
		const resources = new Map(
			images.map((image) => {
				return [image.resource.id, image.resource];
			}),
		);
		const externalImages = new Set<string>();
		for (const image of body.querySelectorAll('img')) {
			const source = image.getAttribute('src') ?? '';
			const id = imageIdFromUrl(source);
			if (id) {
				const resource = resources.get(id);
				if (!resource) {
					throw new ApiError(
						422,
						'ARCHIVE_INCOMPLETE',
						`文档包缺少本地图片 ${id}。请重试图片或仅下载正文 HTML。`,
					);
				}
				image.setAttribute('src', resource.path);
			} else {
				externalImages.add(source);
			}
		}
		const portable = { ...document, content: body.innerHTML };
		const title = page.createElement('title');
		title.textContent = document.title || document.name;
		const charset = page.createElement('meta');
		charset.setAttribute('charset', 'UTF-8');
		const viewport = page.createElement('meta');
		viewport.name = 'viewport';
		viewport.content = 'width=device-width, initial-scale=1';
		const stylesheet = page.createElement('link');
		stylesheet.rel = 'stylesheet';
		stylesheet.href = 'styles.css';
		page.head.append(charset, viewport, title, stylesheet);
		const heading = page.createElement('h1');
		heading.textContent = document.title || document.name;
		const metadata = page.createElement('p');
		metadata.textContent = [document.author, document.previewDate].filter(Boolean).join(' · ');
		page.body.append(heading, metadata, body);
		const entries: Zippable = {};
		const files: ArchiveManifest['files'] = [];
		let total = 0;
		function add(
			path: string,
			role: ArchiveManifest['files'][number]['role'],
			data: string | Buffer,
		) {
			const bytes = typeof data === 'string' ? Buffer.from(data, 'utf8') : data;
			total += bytes.length;
			if (total > archiveMaxBytes) {
				throw new ApiError(
					413,
					'ARCHIVE_TOO_LARGE',
					'文档包总大小上限为 128 MiB，请减少图片后重试，或仅下载正文 HTML。',
				);
			}
			entries[path] = [bytes, { level: role === 'image' ? 0 : 6 }];
			files.push({
				path,
				role,
				size: bytes.length,
				sha256: createHash('sha256').update(bytes).digest('hex'),
			});
		}
		add(`${document.type}.json`, 'document', JSON.stringify(portable, null, '\t') + '\n');
		add(
			'styles.css',
			'stylesheet',
			'body { max-width: 780px; padding: 24px; margin: auto; }\n' +
			articleContentStyle('.article-body'),
		);
		add('preview.html', 'preview', '<!doctype html>\n' + page.documentElement.outerHTML);
		add(
			'README.txt',
			'instructions',
			`微信文章编辑器文档包 v1\n\n解压后打开 preview.html 查看正文，${document.type}.json 保存可编辑内容和元信息。\n本地图片：${images.length} 个，已完整包含上传后的原字节，不再次压缩。\n外链图片：${externalImages.size} 个，仅保留 URL，显示依赖原站访问能力，未包含图片字节。\n包内 images/ 是相对路径，styles.css 提供 v1 正文样式。manifest.json 记录类型、版本、文件大小和 SHA-256。\n交换文档使用独立 ID、revision 1 和 deletedAt null，不含服务器工作副本或本机恢复信息。\n后续导入必须创建新文档及资源 ID，不得覆盖来源文章、模板或服务器草稿。\n`,
		);
		for (const image of images) {
			add(image.resource.path, 'image', image.bytes);
		}
		const manifest = archiveManifestSchema.parse({
			formatVersion: archiveFormatVersion,
			type: 'wechat-article-frame-package',
			documentType: document.type,
			documentPath: `${document.type}.json`,
			styleVersion: document.styleVersion,
			exportedAt: document.updatedAt,
			complete: true,
			files,
			externalImages: [...externalImages],
		});
		const manifestBytes = Buffer.from(JSON.stringify(manifest, null, '\t') + '\n');
		if (total + manifestBytes.length > archiveMaxBytes) {
			throw new ApiError(
				413,
				'ARCHIVE_TOO_LARGE',
				'文档包文件总大小超过 128 MiB，请减少图片后重试。',
			);
		}
		entries['manifest.json'] = manifestBytes;
		const bytes = Buffer.from(zipSync(entries));
		if (bytes.length > archiveMaxBytes) {
			throw new ApiError(413, 'ARCHIVE_TOO_LARGE', '文档包超过 128 MiB，请减少图片后重试。');
		}
		return {
			bytes,
			filename: archiveFilename(document.name),
			images: images.length,
			externalImages: externalImages.size,
		};
	} finally {
		dom.window.close();
	}
}
