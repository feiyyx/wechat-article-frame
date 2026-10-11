import * as files from 'node:fs/promises';
import { constants } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { join, resolve } from 'node:path';
import { ApiError } from './api-error';
import {
	articleDocumentSchema,
	articleIdSchema,
	articleMaxFileBytes,
	articleFormatVersion,
	type ArticleDocument,
	type ArticleInput,
	type ArticleList,
} from './article-document';
import { articleStyleVersion } from './article-style';
import { articleInput, articleMetadata } from './article-fields';

type FileSystem = Pick<typeof files, 'mkdir' | 'lstat' | 'open' | 'rename' | 'rm' | 'readdir'>;
// Services are request-scoped. The queue must instead be shared by all requests.
const writes = new Map<string, Promise<unknown>>();

function errorCode(error: unknown): string | undefined {
	return error && typeof error === 'object' && 'code' in error ? String(error.code) : undefined;
}

async function serial<T>(key: string, operation: () => Promise<T>): Promise<T> {
	const current = (writes.get(key) ?? Promise.resolve()).catch(() => {
	}).then(operation);
	writes.set(key, current);
	try {
		return await current;
	} finally {
		if (writes.get(key) === current) {
			writes.delete(key);
		}
	}
}

export class ArticleRepository {
	readonly directory: string;
	constructor(
		directory: string,
		private readonly io: FileSystem = files,
	) {
		this.directory = resolve(directory);
	}
	private id(value: string): string {
		const parsed = articleIdSchema.safeParse(value);
		if (!parsed.success) {
			throw new ApiError(400, 'INVALID_PARAMETER', '文章 ID 不正确。');
		}
		return parsed.data;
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
				'数据目录包含不安全路径，请检查本地数据配置。',
			);
		}
	}
	private async location(id: string, create = false): Promise<string> {
		if (create) {
			await this.io.mkdir(this.directory, { recursive: true });
		}
		await this.checkedDirectory(this.directory);
		await this.checkedDirectory(join(this.directory, 'articles'), create);
		return join(this.directory, 'articles', id);
	}
	async list(deleted = false): Promise<ArticleList> {
		const directory = join(this.directory, 'articles');
		try {
			await this.checkedDirectory(this.directory);
			await this.checkedDirectory(directory);
		} catch (error) {
			if (errorCode(error) === 'ENOENT') {
				return { articles: [], issues: [] };
			}
			throw error;
		}
		const entries = await this.io.readdir(directory, { withFileTypes: true, encoding: 'utf8' });
		const result: ArticleList = { articles: [], issues: [] };
		const ids = entries.filter((entry) => {
			const id = articleIdSchema.safeParse(entry.name);
			// Generated UUID paths are canonical lowercase; never follow a directory alias.
			return (
				entry.isDirectory() &&
				!entry.isSymbolicLink() &&
				id.success &&
				id.data === entry.name
			);
		});
		// Bound simultaneous file reads even when a data directory contains many documents.
		for (let offset = 0; offset < ids.length; offset += 8) {
			await Promise.all(
				ids.slice(offset, offset + 8).map(async (entry) => {
					try {
						const stat = await this.io.lstat(
							join(directory, entry.name, 'article.json'),
						);
						if (stat.isSymbolicLink()) {
							return;
						}
						const document = await this.snapshot(entry.name);
						if (Boolean(document.deletedAt) === deleted) {
							result.articles.push(articleMetadata(document));
						}
					} catch (error) {
						result.issues.push({
							id: entry.name,
							code:
								error instanceof ApiError
									? error.code
									: errorCode(error) === 'ENOENT'
										? 'ARTICLE_NOT_FOUND'
										: 'STORAGE_ERROR',
							message:
								error instanceof ApiError
									? error.message
									: errorCode(error) === 'ENOENT'
										? '文章文件缺失，请检查目录并保留现有数据。'
										: '文章文件无法读取，请检查文件权限并保留原文件。',
						});
					}
				}),
			);
		}
		result.articles.sort((left, right) => {
			return (
				Date.parse(deleted ? right.deletedAt! : right.updatedAt) -
				Date.parse(deleted ? left.deletedAt! : left.updatedAt) ||
				(left.id < right.id ? -1 : left.id > right.id ? 1 : 0)
			);
		});
		result.issues.sort((left, right) => {
			return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
		});
		return result;
	}
	private active(document: ArticleDocument) {
		if (document.deletedAt) {
			throw new ApiError(
				410,
				'ARTICLE_DELETED',
				'文章已删除，请到文章列表的“已删除”中恢复，或将当前内容另存为副本。',
			);
		}
	}
	private checkRevision(document: ArticleDocument, revision: number) {
		if (document.revision !== revision) {
			throw new ApiError(
				409,
				'ARTICLE_CONFLICT',
				'文章已有修改或删除状态变化，请保留当前内容并刷新列表核对最新版本。',
			);
		}
	}
	private nextVersion(document: ArticleDocument) {
		if (document.revision === Number.MAX_SAFE_INTEGER) {
			throw new ApiError(
				409,
				'ARTICLE_CONFLICT',
				'文章修订号已达上限，请保留当前内容并另存为副本。',
			);
		}
		return {
			updatedAt: new Date(
				Math.max(Date.now(), Date.parse(document.updatedAt) + 1),
			).toISOString(),
			revision: document.revision + 1,
		};
	}
	async read(value: string, deleted = false): Promise<ArticleDocument> {
		const document = await this.snapshot(value);
		if (deleted) {
			if (!document.deletedAt) {
				throw new ApiError(409, 'ARTICLE_NOT_DELETED', '文章已恢复，请刷新正常文章列表。');
			}
		} else {
			this.active(document);
		}
		return document;
	}
	private async snapshot(value: string): Promise<ArticleDocument> {
		const id = this.id(value);
		try {
			const folder = await this.location(id);
			await this.checkedDirectory(folder);
			const path = join(folder, 'article.json');
			const stat = await this.io.lstat(path);
			if (stat.isSymbolicLink() || !stat.isFile()) {
				throw new ApiError(503, 'STORAGE_UNSAFE_PATH', '文章文件不是安全的普通文件。');
			}
			const handle = await this.io.open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
			let source: string;
			try {
				if ((await handle.stat()).size > articleMaxFileBytes) {
					throw new ApiError(
						422,
						'INVALID_DOCUMENT',
						'文章文件过大，无法读取。请保留文件并检查内容。',
					);
				}
				source = await handle.readFile('utf8');
			} finally {
				await handle.close();
			}
			let data: unknown;
			try {
				data = JSON.parse(source);
			} catch {
				throw new ApiError(
					422,
					'INVALID_DOCUMENT',
					'文章文件损坏，无法读取。请保留文件并检查备份。',
				);
			}
			if (
				data &&
				typeof data === 'object' &&
				(('formatVersion' in data && data.formatVersion !== articleFormatVersion) ||
					('styleVersion' in data && data.styleVersion !== articleStyleVersion))
			) {
				throw new ApiError(
					422,
					'UNSUPPORTED_DOCUMENT_VERSION',
					'文章格式或样式版本不受支持，请保留文件并使用兼容版本打开。',
				);
			}
			const parsed = articleDocumentSchema.safeParse(data);
			if (!parsed.success || parsed.data.id !== id) {
				throw new ApiError(
					422,
					'INVALID_DOCUMENT',
					'文章文件结构、类型或 ID 不正确。请保留文件并检查备份。',
				);
			}
			return parsed.data;
		} catch (error) {
			if (errorCode(error) === 'ENOENT') {
				throw new ApiError(
					404,
					'ARTICLE_NOT_FOUND',
					'文章不存在或已被移走，请检查保存的链接。',
				);
			}
			throw error;
		}
	}
	private async write(folder: string, document: ArticleDocument) {
		const source = JSON.stringify(document, null, '\t') + '\n';
		if (Buffer.byteLength(source) > articleMaxFileBytes) {
			throw new ApiError(413, 'DOCUMENT_TOO_LARGE', '文章文件过大，请缩小正文后重试。');
		}
		const temporary = join(folder, `.${randomUUID()}.tmp`);
		let published = false;
		try {
			const handle = await this.io.open(
				temporary,
				constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW,
				0o600,
			);
			try {
				await handle.writeFile(source, 'utf8');
				await handle.sync();
			} finally {
				await handle.close();
			}
			await this.checkedDirectory(folder);
			await this.io.rename(temporary, join(folder, 'article.json'));
			published = true;
		} finally {
			if (!published) {
				await this.io.rm(temporary, { force: true });
			}
		}
	}
	async create(document: ArticleDocument): Promise<ArticleDocument> {
		document = articleDocumentSchema.parse(document);
		const id = this.id(document.id);
		return serial(join(this.directory, id), async () => {
			const destination = await this.location(id, true);
			try {
				await this.io.lstat(destination);
				throw new ApiError(409, 'ARTICLE_EXISTS', '文章 ID 已存在，请重新新建文章。');
			} catch (error) {
				if (errorCode(error) !== 'ENOENT') {
					throw error;
				}
			}
			const staging = join(this.directory, '.staging');
			await this.checkedDirectory(staging, true);
			const temporary = join(staging, randomUUID());
			await this.io.mkdir(temporary);
			let published = false;
			try {
				await this.write(temporary, document);
				await this.checkedDirectory(join(this.directory, 'articles'));
				await this.io.rename(temporary, destination);
				published = true;
				return document;
			} finally {
				if (!published) {
					await this.io.rm(temporary, { force: true, recursive: true });
				}
			}
		});
	}
	async update(
		value: string,
		input: ArticleInput,
		revision: number,
		normalize?: (content: string) => string,
	): Promise<ArticleDocument> {
		return this.patch(value, input, revision, normalize);
	}
	async rename(value: string, name: string, revision: number): Promise<ArticleDocument> {
		return this.patch(value, { name }, revision);
	}
	async duplicate(
		value: string,
		revision: number,
		normalize: (content: string) => string,
	): Promise<ArticleDocument> {
		const id = this.id(value);
		return serial(join(this.directory, id), async () => {
			const source = await this.snapshot(id);
			this.checkRevision(source, revision);
			this.active(source);
			const now = new Date().toISOString();
			return this.create({
				...articleInput(source),
				name: source.name.slice(0, 117) + ' 副本',
				content: normalize(source.content),
				id: randomUUID(),
				deletedAt: null,
				createdAt: now,
				updatedAt: now,
				revision: 1,
			});
		});
	}
	async setDeleted(value: string, revision: number, deleted: boolean): Promise<ArticleDocument> {
		const id = this.id(value);
		return serial(join(this.directory, id), async () => {
			const previous = await this.snapshot(id);
			this.checkRevision(previous, revision);
			if (Boolean(previous.deletedAt) === deleted) {
				return previous;
			}
			const next = this.nextVersion(previous);
			const document = { ...previous, ...next, deletedAt: deleted ? next.updatedAt : null };
			await this.write(await this.location(id), document);
			return document;
		});
	}
	private async patch(
		value: string,
		input: Partial<ArticleInput>,
		revision: number,
		normalize?: (content: string) => string,
	): Promise<ArticleDocument> {
		const id = this.id(value);
		return serial(join(this.directory, id), async () => {
			const previous = await this.snapshot(id);
			this.checkRevision(previous, revision);
			this.active(previous);
			const prepared =
				normalize && input.content !== undefined
					? { ...input, content: normalize(input.content) }
					: input;
			const document: ArticleDocument = {
				...previous,
				...prepared,
				...this.nextVersion(previous),
			};
			await this.write(await this.location(id), document);
			return document;
		});
	}
}
