import { Controller } from 'egg';
import { archiveInputSchema } from '../lib/archive-document';
import { articleIdSchema } from '../lib/article-document';
import { validateDocument, documentDeletedQuery } from '../lib/document-validation';

export default class ArchiveController extends Controller {
	async current() {
		const input = validateDocument(archiveInputSchema, this.ctx.request.body, '导出文档');
		this.respond(await this.ctx.business.archive.current(input));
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
