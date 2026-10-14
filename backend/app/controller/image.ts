import { Controller } from 'egg';
import { imageIdSchema } from '../lib/image-resource';
import { validateDocument } from '../lib/document-validation';
import { ApiError } from '../lib/api-error';

export default class ImageController extends Controller {
	async upload() {
		if (!this.ctx.is('application/octet-stream')) {
			throw new ApiError(415, 'INVALID_IMAGE_REQUEST', '请使用二进制图片上传。');
		}
		const data = await this.ctx.business.image.upload(this.ctx.req);
		this.ctx.status = 201;
		this.ctx.body = { success: true, data };
	}
	async read() {
		const id = validateDocument(imageIdSchema, this.ctx.params.id);
		const { resource, bytes } = await this.ctx.business.image.read(id);
		this.ctx.set('Content-Type', resource.mime);
		this.ctx.set('X-Content-Type-Options', 'nosniff');
		this.ctx.set('Content-Disposition', `inline; filename="${resource.path.split('/').pop()}"`);
		this.ctx.set('Cache-Control', 'private, max-age=31536000, immutable');
		this.ctx.body = bytes;
	}
	async metadata() {
		this.ctx.set('Cache-Control', 'no-store');
		const id = validateDocument(imageIdSchema, this.ctx.params.id);
		// A descriptor is reusable only while the corresponding complete resource is readable.
		const { resource } = await this.ctx.business.image.read(id);
		this.ctx.body = { success: true, data: resource };
	}
}
