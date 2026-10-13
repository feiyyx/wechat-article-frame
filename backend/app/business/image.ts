import { Service } from 'egg';
import type { IncomingMessage } from 'node:http';
import { imageUrl } from '../lib/image-resource';

export default class ImageBusiness extends Service {
	async upload(stream: IncomingMessage) {
		const resource = await this.service.image.upload(stream);
		return { resource, url: imageUrl(resource.id) };
	}
	async read(id: string) {
		return this.service.image.read(id);
	}
}
