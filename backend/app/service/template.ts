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
	async read(id: string) {
		return this.storage((repository) => {
			return repository.read(id);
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
