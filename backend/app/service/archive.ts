import { Service } from 'egg';
import { buildArchive, type ArchiveImage } from '../lib/archive-builder';
import type { ArchiveDocument } from '../lib/archive-document';

export default class ArchiveService extends Service {
	async build(document: ArchiveDocument, images: ArchiveImage[]) {
		return buildArchive(document, images);
	}
}
