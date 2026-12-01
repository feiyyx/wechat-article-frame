import { DocumentRequestError } from '../request/document';
import { ImageSaveError } from './image.store';

// The bottom bar only repeats one short reason with the action that resolves it, so a
// failure has to say which of those the author actually needs.
export type SaveFailure = 'name' | 'image' | 'conflict' | 'other' | '';

const conflictCodes = new Set([
	'ARTICLE_CONFLICT',
	'ARTICLE_DELETED',
	'ARTICLE_NOT_FOUND',
	'TEMPLATE_CONFLICT',
	'TEMPLATE_DELETED',
	'TEMPLATE_NOT_FOUND',
	'DRAFT_CONFLICT',
	'DRAFT_DELETED',
	'DRAFT_EXISTS',
	'DRAFT_RETAINED',
	'DRAFT_NOT_FOUND',
	'DRAFT_SOURCE_CHANGED',
	'DRAFT_STATE_UNAVAILABLE',
]);

export function classifySaveFailure(error: unknown): SaveFailure {
	if (error instanceof ImageSaveError) {
		return 'image';
	}
	if (error instanceof DocumentRequestError) {
		if (conflictCodes.has(error.code)) {
			return 'conflict';
		}
		if (error.code === 'INVALID_PARAMETER' && error.message.includes('名称')) {
			return 'name';
		}
		return 'other';
	}
	// Locally generated image failures reached this point as plain messages before the
	// typed error existed; keep them recognisable for saved sessions.
	if (error instanceof Error && error.message.includes('图片')) {
		return 'image';
	}
	return 'other';
}
