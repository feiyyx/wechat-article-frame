import { Controller } from 'egg';
import { archiveInputSchema } from '../lib/archive-document';
import { articleIdSchema } from '../lib/article-document';
import { validateDocument, documentDeletedQuery } from '../lib/document-validation';
import { ApiError } from '../lib/api-error';

export default class ArchiveController extends Controller {
	async restore() {
		if (!this.ctx.is('application/octet-stream')) {
			throw new ApiError(
				415,
				'INVALID_ARCHIVE_REQUEST',
				'请选择 ZIP 文档包并使用二进制上传。',
			);
		}
		const data = await this.ctx.business.archive.restore(this.ctx.req);
		this.ctx.status = 201;
		this.ctx.body = { success: true, data };
	}
	async current() {
		const input = validateDocument(archiveInputSchema, this.ctx.request.body, '导出文档');
		this.respond(await this.ctx.business.archive.current(input));
	}
	async savedTemplate() {
		const id = validateDocument(articleIdSchema, this.ctx.params.id, '模板');
		this.respond(
			await this.ctx.business.archive.savedTemplate(
				id,
				documentDeletedQuery(this.ctx, '模板'),
			),
		);
	}
	async saved() {
		const id = validateDocument(articleIdSchema, this.ctx.params.id);
		this.respond(await this.ctx.business.archive.saved(id, documentDeletedQuery(this.ctx)));
	}
	private respond(archive: {
		bytes: Buffer;
		filename: string;
		images: number;
		externalImages: number;
	}) {
		this.ctx.set('Content-Type', 'application/zip');
		this.ctx.set(
			'Content-Disposition',
			`attachment; filename="document-package.zip"; filename*=UTF-8''${encodeURIComponent(
				archive.filename,
			).replace(/['()*]/g, (character) => {
				return '%' + character.charCodeAt(0).toString(16);
			})}`,
		);
		this.ctx.set('Cache-Control', 'no-store');
		this.ctx.set('X-Content-Type-Options', 'nosniff');
		this.ctx.set('X-Archive-Format-Version', '1');
		this.ctx.set('X-Archive-Images', String(archive.images));
		this.ctx.set('X-Archive-External-Images', String(archive.externalImages));
		this.ctx.body = archive.bytes;
	}
}
