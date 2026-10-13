import { Service } from 'egg';
import { ArticleRepository } from '../lib/article-repository';
import { ApiError } from '../lib/api-error';
import type { ArticleDocument, ArticleInput } from '../lib/article-document';

export default class ArticleService extends Service {
	private async storage<T>(operation: (repository: ArticleRepository) => Promise<T>): Promise<T> {
		try {
			return await operation(new ArticleRepository(this.config.storage.directory));
		} catch (error) {
			if (error instanceof ApiError) {
				throw error;
			}
			this.ctx.logger.error(error);
			throw new ApiError(
				503,
				'STORAGE_ERROR',
				'文章读写失败，请检查服务器数据目录权限和磁盘空间后重试。当前草稿仍可保留。',
			);
		}
	}
	async read(id: string, deleted = false) {
		return this.storage((repository) => {
			return repository.read(id, deleted);
		});
	}
	async list(deleted = false) {
		return this.storage((repository) => {
			return repository.list(deleted);
		});
	}
	async rename(id: string, name: string, revision: number) {
		return this.storage((repository) => {
			return repository.rename(id, name, revision);
		});
	}
	async duplicate(
		id: string,
		revision: number,
		normalize: (
			content: string,
			resources: ArticleInput['resources'],
		) => string | Promise<string>,
	) {
		return this.storage((repository) => {
			return repository.duplicate(id, revision, normalize);
		});
	}
	async setDeleted(id: string, revision: number, deleted: boolean) {
		return this.storage((repository) => {
			return repository.setDeleted(id, revision, deleted);
		});
	}
	async create(document: ArticleDocument) {
		return this.storage((repository) => {
			return repository.create(document);
		});
	}
	async update(
		id: string,
		input: ArticleInput,
		revision: number,
		normalize: (
			content: string,
			resources: ArticleInput['resources'],
		) => string | Promise<string>,
	) {
		return this.storage((repository) => {
			return repository.update(id, input, revision, normalize);
		});
	}
}
