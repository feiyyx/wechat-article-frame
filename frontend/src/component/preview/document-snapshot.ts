export type PreviewKind = 'article' | 'template';

// A reading snapshot has no editor identity, save baseline or mutation methods.
export interface DocumentPreviewSnapshot {
	readonly kind: PreviewKind;
	readonly source: 'session' | 'saved';
	readonly name: string;
	readonly html: string;
	readonly title: string;
	readonly author?: string;
	readonly date?: string;
	readonly savedAt?: string;
}

export function documentPreviewSnapshot(
	document: {
		type: PreviewKind;
		name: string;
		content: string;
		title?: string;
		author?: string;
		previewDate?: string | null;
		updatedAt?: string;
	},
	source: DocumentPreviewSnapshot['source'],
): DocumentPreviewSnapshot {
	return {
		kind: document.type,
		source,
		name: document.name,
		html: document.content,
		title:
			document.title?.trim() ||
			document.name.trim() ||
			(document.type === 'template' ? '模板标题' : '文章标题'),
		author: document.author?.trim() || undefined,
		date: document.previewDate || undefined,
		savedAt: source === 'saved' ? document.updatedAt : undefined,
	};
}
