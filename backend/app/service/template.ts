import { Service } from 'egg';
import { TemplateRepository } from '../lib/template-repository';
import { ApiError } from '../lib/api-error';
import type { TemplateDocument, TemplateInput } from '../lib/template-document';

export default class TemplateService extends Service {
	private async storage<T>(
		operation: (repository: TemplateRepository) => Promise<T>,
	): Promise<T> {
		try {
			return await operation(new TemplateRepository(this.config.storage.directory));
		} catch (error) {
			if (error instanceof ApiError) {
				throw error;
			}
			this.ctx.logger.error(error);
			throw new ApiError(
				503,
				'STORAGE_ERROR',
				'模板读写失败，请检查数据目录权限和磁盘空间。当前编辑内容仍保留。',
			);
		}
	}
	async create(document: TemplateDocument) {
		return this.storage((repository) => {
			return repository.create(document);
		});
	}
	async atRevision<T>(
		id: string,
		revision: number,
		operation: (document: TemplateDocument) => Promise<T>,
	) {
		return this.storage((repository) => {
			return repository.atRevision(id, revision, operation);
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
	async rename(id: string, name: string, revision: number) {
		return this.storage((repository) => {
			return repository.rename(id, name, revision);
		});
	}
	async duplicate(
		id: string,
		revision: number,
		normalize: (content: string, resources: TemplateInput['resources']) => Promise<string>,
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
	async update(
		id: string,
		input: TemplateInput,
		revision: number,
		normalize: (content: string, resources: TemplateInput['resources']) => Promise<string>,
	) {
		return this.storage((repository) => {
			return repository.update(id, input, revision, normalize);
		});
	}
}
