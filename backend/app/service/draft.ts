import { Service } from 'egg';
import { DraftRepository } from '../lib/draft-repository';
import { ApiError } from '../lib/api-error';
import type { DraftDocument, DraftInput } from '../lib/draft-document';

export default class DraftService extends Service {
	private async storage<Result>(
		operation: (repository: DraftRepository) => Promise<Result>,
	): Promise<Result> {
		try {
			return await operation(new DraftRepository(this.config.storage.directory));
		} catch (error) {
			if (error instanceof ApiError) {
				throw error;
			}
			this.ctx.logger.error(error);
			throw new ApiError(
				503,
				'STORAGE_ERROR',
				'草稿读写失败，请检查服务器数据目录权限和磁盘空间后重试。当前编辑内容仍保留。',
			);
		}
	}
	async create(document: DraftDocument) {
		return this.storage((repository) => {
			return repository.create(document);
		});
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
	async forArticle(id: string) {
		return this.storage((repository) => {
			return repository.forArticle(id);
		});
	}
	async overwrite(
		id: string,
		input: DraftInput,
		revision: number,
		normalize: (content: string) => string | Promise<string>,
	) {
		return this.storage((repository) => {
			return repository.overwrite(id, input, revision, normalize);
		});
	}
	async update(
		id: string,
		input: DraftInput,
		revision: number,
		normalize: (content: string) => string | Promise<string>,
	) {
		return this.storage((repository) => {
			return repository.update(id, input, revision, normalize);
		});
	}
	async setDeleted(id: string, revision: number, deleted: boolean) {
		return this.storage((repository) => {
			return repository.setDeleted(id, revision, deleted);
		});
	}
}
