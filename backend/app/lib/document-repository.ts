import * as files from 'node:fs/promises';
import { constants } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { join, resolve } from 'node:path';
import { ApiError } from './api-error';
import { articleIdSchema, articleMaxFileBytes, articleFormatVersion } from './article-document';
import type { z } from 'zod';
import { articleStyleVersion } from './article-style';

export type DocumentFileSystem = Pick<
	typeof files,
	'mkdir' | 'lstat' | 'open' | 'rename' | 'rm' | 'readdir'
>;
interface StoredDocument {
	id: string;
	deletedAt: string | null;
	createdAt: string;
	updatedAt: string;
	revision: number;
}
type Metadata = Pick<StoredDocument, 'id' | 'deletedAt' | 'updatedAt'>;
interface StorageContract<Document, Item> {
	namespace: 'articles' | 'drafts' | 'templates' | 'deliveries';
	fileName: 'article.json' | 'draft.json' | 'template.json' | 'delivery.json';
	label: '文章' | '草稿' | '模板' | '交稿记录';
	prefix: 'ARTICLE' | 'DRAFT' | 'TEMPLATE' | 'DELIVERY';
	schema: z.ZodType<Document>;
	metadata: (document: Document) => Item;
}
// Services are request-scoped. The queue must instead be shared by all requests.
const writes = new Map<string, Promise<unknown>>();

function errorCode(error: unknown): string | undefined {
	return error && typeof error === 'object' && 'code' in error ? String(error.code) : undefined;
}

export async function serialDocumentWrite<T>(key: string, operation: () => Promise<T>): Promise<T> {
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

const serial = serialDocumentWrite;

export class DocumentRepository<Document extends StoredDocument, Input, Item extends Metadata> {
	readonly directory: string;
	constructor(
		directory: string,
		private readonly contract: StorageContract<Document, Item>,
		private readonly io: DocumentFileSystem = files,
	) {
		this.directory = resolve(directory);
	}
	private id(value: string): string {
		const parsed = articleIdSchema.safeParse(value);
		if (!parsed.success) {
			throw new ApiError(400, 'INVALID_PARAMETER', `${this.contract.label} ID 不正确。`);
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
		await this.checkedDirectory(join(this.directory, this.contract.namespace), create);
		return join(this.directory, this.contract.namespace, id);
	}
	async scan(deleted = false) {
		const directory = join(this.directory, this.contract.namespace);
		try {
			await this.checkedDirectory(this.directory);
			await this.checkedDirectory(directory);
		} catch (error) {
			if (errorCode(error) === 'ENOENT') {
				return {
					documents: [] as Item[],
					issues: [] as Array<{ id: string; code: string; message: string }>,
				};
			}
			throw error;
		}
		const entries = await this.io.readdir(directory, { withFileTypes: true, encoding: 'utf8' });
		const result = {
			documents: [] as Item[],
			issues: [] as Array<{ id: string; code: string; message: string }>,
		};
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
							join(directory, entry.name, this.contract.fileName),
						);
						if (stat.isSymbolicLink()) {
							return;
						}
						const document = await this.snapshot(entry.name);
						if (Boolean(document.deletedAt) === deleted) {
							result.documents.push(this.contract.metadata(document));
						}
					} catch (error) {
						result.issues.push({
							id: entry.name,
							code:
								error instanceof ApiError
									? error.code
									: errorCode(error) === 'ENOENT'
										? `${this.contract.prefix}_NOT_FOUND`
										: 'STORAGE_ERROR',
							message:
								error instanceof ApiError
									? error.message
									: errorCode(error) === 'ENOENT'
										? `${this.contract.label}文件缺失，请检查目录并保留现有数据。`
										: `${this.contract.label}文件无法读取，请检查文件权限并保留原文件。`,
						});
					}
				}),
			);
		}
		result.documents.sort((left, right) => {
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
	private active(document: Document) {
		if (document.deletedAt) {
			throw new ApiError(
				410,
				`${this.contract.prefix}_DELETED`,
				`${this.contract.label}已删除，请保留当前内容，恢复后重新打开，或另存为新文档。`,
			);
		}
	}
	private checkRevision(document: Document, revision: number) {
		if (document.revision !== revision) {
			throw new ApiError(
				409,
				`${this.contract.prefix}_CONFLICT`,
				`${this.contract.label}已有修改或删除状态变化，请保留当前内容并核对最新版本。`,
			);
		}
	}
	private nextVersion(document: Document) {
		if (document.revision === Number.MAX_SAFE_INTEGER) {
			throw new ApiError(
				409,
				`${this.contract.prefix}_CONFLICT`,
				`${this.contract.label}修订号已达上限，请保留当前内容并另存为副本。`,
			);
		}
		return {
			updatedAt: new Date(
				Math.max(Date.now(), Date.parse(document.updatedAt) + 1),
			).toISOString(),
			revision: document.revision + 1,
		};
	}
	async read(value: string, deleted = false): Promise<Document> {
		const document = await this.snapshot(value);
		if (deleted) {
			if (!document.deletedAt) {
				throw new ApiError(
					409,
					`${this.contract.prefix}_NOT_DELETED`,
					`${this.contract.label}已恢复，请重新读取正常记录。`,
				);
			}
		} else {
			this.active(document);
		}
		return document;
	}
	private async snapshot(value: string): Promise<Document> {
		const id = this.id(value);
		try {
			const folder = await this.location(id);
			await this.checkedDirectory(folder);
			const path = join(folder, this.contract.fileName);
			const stat = await this.io.lstat(path);
			if (stat.isSymbolicLink() || !stat.isFile()) {
				throw new ApiError(
					503,
					'STORAGE_UNSAFE_PATH',
					`${this.contract.label}文件不是安全的普通文件。`,
				);
			}
			const handle = await this.io.open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
			let source: string;
			try {
				if ((await handle.stat()).size > articleMaxFileBytes) {
					throw new ApiError(
						422,
						'INVALID_DOCUMENT',
						`${this.contract.label}文件过大，无法读取。请保留文件并检查内容。`,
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
					`${this.contract.label}文件损坏，无法读取。请保留文件并检查备份。`,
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
					`${this.contract.label}格式或样式版本不受支持，请保留文件并使用兼容版本打开。`,
				);
			}
			const parsed = this.contract.schema.safeParse(data);
			if (!parsed.success || parsed.data.id !== id) {
				throw new ApiError(
					422,
					'INVALID_DOCUMENT',
					`${this.contract.label}文件结构、类型或 ID 不正确。请保留文件并检查备份。`,
				);
			}
			return parsed.data;
		} catch (error) {
			if (errorCode(error) === 'ENOENT') {
				throw new ApiError(
					404,
					`${this.contract.prefix}_NOT_FOUND`,
					`${this.contract.label}不存在或已被移走，请检查保存的链接。`,
				);
			}
			throw error;
		}
	}
	private async write(folder: string, document: Document) {
		const source = JSON.stringify(document, null, '\t') + '\n';
		if (Buffer.byteLength(source) > articleMaxFileBytes) {
			throw new ApiError(
				413,
				'DOCUMENT_TOO_LARGE',
				`${this.contract.label}文件过大，请缩小正文后重试。`,
			);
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
			await this.io.rename(temporary, join(folder, this.contract.fileName));
			published = true;
		} finally {
			if (!published) {
				await this.io.rm(temporary, { force: true });
			}
		}
	}
	async create(document: Document): Promise<Document> {
		document = this.contract.schema.parse(document);
		const id = this.id(document.id);
		return serial(join(this.directory, this.contract.namespace, id), async () => {
			const destination = await this.location(id, true);
			try {
				await this.io.lstat(destination);
				throw new ApiError(
					409,
					`${this.contract.prefix}_EXISTS`,
					`${this.contract.label} ID 已存在，请重新新建文档。`,
				);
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
				await this.checkedDirectory(join(this.directory, this.contract.namespace));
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
	protected async withDocument<Result>(
		value: string,
		revision: number,
		operation: (document: Document) => Promise<Result>,
	): Promise<Result> {
		const id = this.id(value);
		return serial(join(this.directory, this.contract.namespace, id), async () => {
			const source = await this.snapshot(id);
			this.checkRevision(source, revision);
			this.active(source);
			return operation(source);
		});
	}
	async setDeleted(value: string, revision: number, deleted: boolean): Promise<Document> {
		const id = this.id(value);
		return serial(join(this.directory, this.contract.namespace, id), async () => {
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
	protected async patch(
		value: string,
		input: Partial<Input>,
		revision: number,
		prepare?: (
			input: Partial<Input>,
			previous: Document,
		) => Partial<Input> | Promise<Partial<Input>>,
	): Promise<Document> {
		return this.withDocument(value, revision, async (previous) => {
			const prepared = prepare ? await prepare(input, previous) : input;
			const document = this.contract.schema.parse({
				...previous,
				...prepared,
				...this.nextVersion(previous),
			});
			await this.write(await this.location(previous.id), document);
			return document;
		});
	}
}
