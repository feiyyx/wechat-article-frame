import { createHash } from 'node:crypto';
import { JSDOM } from 'jsdom';
import {
	archiveDocumentSchema,
	archiveManifestSchema,
	type ArchiveDocument,
} from './archive-document';
import { archiveFormatVersion } from './archive-policy';
import { articleStyleVersion } from './article-style';
import { ApiError } from './api-error';
import {
	inspectArchiveZip,
	inflateArchiveEntry,
	invalidArchive,
	archiveEntryLimit,
} from './archive-zip';
import { cleanArticleUrl } from './article-html';

export interface UnpackedArchive {
	document: ArchiveDocument;
	images: Map<string, Buffer>;
}
function json(bytes: Buffer): unknown {
	try {
		return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
	} catch {
		throw invalidArchive('文档包 JSON 损坏，请重新导出后重试。');
	}
}
function knownVersion(value: unknown) {
	if (
		value &&
		typeof value === 'object' &&
		(('formatVersion' in value && value.formatVersion !== archiveFormatVersion) ||
			('styleVersion' in value && value.styleVersion !== articleStyleVersion))
	) {
		throw new ApiError(
			422,
			'UNSUPPORTED_ARCHIVE_VERSION',
			'文档包格式或样式版本不受支持，请使用兼容版本打开，或重新导出 v1 文档包。',
		);
	}
}
export async function unpackArchive(bytes: Buffer): Promise<UnpackedArchive> {
	const entries = inspectArchiveZip(bytes);
	const manifestEntry = entries.get('manifest.json');
	if (!manifestEntry) {
		throw invalidArchive('缺少文档包清单，请选择本应用导出的完整 ZIP。');
	}
	const rawManifest = json(await inflateArchiveEntry(manifestEntry));
	knownVersion(rawManifest);
	const parsedManifest = archiveManifestSchema.safeParse(rawManifest);
	if (!parsedManifest.success) {
		throw invalidArchive('文档包清单结构不正确，请重新导出后重试。');
	}
	const manifest = parsedManifest.data;
	const paths = new Set(
		manifest.files.map((file) => {
			return file.path;
		}),
	);
	for (const path of paths) {
		archiveEntryLimit(path);
		if (!entries.has(path)) {
			throw new ApiError(
				422,
				'ARCHIVE_INCOMPLETE',
				`文档包缺少 ${path}，请重新导出包含图片的完整 ZIP。`,
			);
		}
	}
	if (
		paths.size !== manifest.files.length ||
		paths.has('manifest.json') ||
		entries.size !== paths.size + 1
	) {
		throw invalidArchive('文档包文件和清单不一致，请重新导出后重试。');
	}
	const expectedRoles = new Map([
		[manifest.documentPath, 'document'],
		['styles.css', 'stylesheet'],
		['preview.html', 'preview'],
		['README.txt', 'instructions'],
	]);
	for (const path of expectedRoles.keys()) {
		if (!paths.has(path)) {
			throw invalidArchive(`文档包缺少 ${path}，请重新导出完整文件。`);
		}
	}
	const files = new Map<string, Buffer>();
	for (const file of manifest.files) {
		if (
			file.role !==
			(expectedRoles.get(file.path) ??
				(file.path.startsWith('images/') ? 'image' : undefined))
		) {
			throw invalidArchive('清单中的文件类型或路径不一致，请重新导出后重试。');
		}
		const entry = entries.get(file.path);
		if (!entry) {
			throw new ApiError(
				422,
				'ARCHIVE_INCOMPLETE',
				`文档包缺少 ${file.path}，请重新导出包含图片的完整 ZIP。`,
			);
		}
		if (file.size !== entry.size) {
			throw invalidArchive('清单中的文件大小不一致，请重新导出后重试。');
		}
		const content = await inflateArchiveEntry(entry);
		if (createHash('sha256').update(content).digest('hex') !== file.sha256) {
			throw invalidArchive('文档包文件哈希不一致，请重新下载或导出后重试。');
		}
		files.set(file.path, content);
	}
	const rawDocument = json(files.get(manifest.documentPath)!);
	knownVersion(rawDocument);
	const parsedDocument = archiveDocumentSchema.safeParse(rawDocument);
	if (
		!parsedDocument.success ||
		parsedDocument.data.type !== manifest.documentType ||
		parsedDocument.data.styleVersion !== manifest.styleVersion
	) {
		throw invalidArchive('文档内容、类型或资源清单不正确，请重新导出后重试。');
	}
	const document = parsedDocument.data;
	const imageFiles = manifest.files.filter((file) => {
		return file.role === 'image';
	});
	if (
		imageFiles.length !== document.resources.length ||
		document.resources.some((resource) => {
			return !imageFiles.some((file) => {
				return file.path === resource.path && file.size === resource.size;
			});
		})
	) {
		throw invalidArchive('文档图片与包内资源清单不一致，请重新导出完整 ZIP。');
	}
	const dom = new JSDOM('');
	try {
		const body = dom.window.document.createElement('template');
		body.innerHTML = document.content;
		const referenced = new Set<string>();
		const external = new Set<string>();
		const local = new Set(
			document.resources.map((resource) => {
				return resource.path;
			}),
		);
		for (const image of body.content.querySelectorAll('img')) {
			const source = cleanArticleUrl(image.getAttribute('src') ?? '', true);
			if (local.has(source)) {
				referenced.add(source);
			} else if (
				/^https?:\/\//i.test(source) &&
				!/(?:#|&)wf-image-import=[0-9a-f-]{36}$/i.test(source)
			) {
				external.add(source);
			} else {
				throw new ApiError(
					422,
					'ARCHIVE_INVALID_REFERENCE',
					'正文含缺失、临时或越界图片引用，请重新导出包含资源的完整文档包。',
				);
			}
		}
		if (
			referenced.size !== local.size ||
			new Set(manifest.externalImages).size !== manifest.externalImages.length ||
				external.size !== manifest.externalImages.length ||
				manifest.externalImages.some((url) => {
					return !external.has(url);
				})
		) {
			throw invalidArchive('正文图片或外链与清单不一致，请重新导出后重试。');
		}
	} finally {
		dom.window.close();
	}
	return {
		document,
		images: new Map(
			document.resources.map((resource) => {
				return [resource.id, files.get(resource.path)!];
			}),
		),
	};
}
