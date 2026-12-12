import { DocumentRepository } from './document-repository';
import { deliverySchema, type Delivery } from './delivery-document';
import { ApiError } from './api-error';
function metadata(record: Delivery) {
	return {
		id: record.id,
		deletedAt: record.deletedAt,
		updatedAt: record.updatedAt,
		method: record.method,
		createdAt: record.createdAt,
		articleId: record.article.id,
		articleRevision: record.article.revision,
	};
}
export class DeliveryRepository extends DocumentRepository<
	Delivery,
	never,
	ReturnType<typeof metadata>
> {
	constructor(directory: string) {
		super(directory, {
			namespace: 'deliveries',
			fileName: 'delivery.json',
			label: '交稿记录',
			prefix: 'DELIVERY',
			schema: deliverySchema,
			metadata,
		});
	}
	async list(articleId: string) {
		const { documents, issues } = await this.scan();
		return {
			items: documents
				.filter((row) => {
					return row.articleId === articleId;
				})
				.map(({
					id,
					method,
					createdAt,
					articleId,
					articleRevision,
				}) => {
					return {
						id,
						method,
						createdAt,
						articleId,
						articleRevision,
					};
				}),
			incomplete: issues.length > 0,
		};
	}
	async get(articleId: string, id: string) {
		const record = await this.read(id);
		if (record.article.id !== articleId) {
			throw new ApiError(404, 'DELIVERY_NOT_FOUND', '未找到该文章的交稿记录。');
		}
		return record;
	}
}
