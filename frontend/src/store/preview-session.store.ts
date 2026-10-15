import { defineStore } from 'pinia';
import type { PreviewKind } from '../component/preview/document-snapshot';

// Memory only: a fresh page must not pass the editor's example text off as a restored draft.
export const usePreviewSessionStore = defineStore('preview-session', {
	state: () => {
		return {
			available: { article: false, template: false },
			lastKind: null as PreviewKind | null,
		};
	},
	actions: {
		remember(kind: PreviewKind) {
			this.available[kind] = true;
			this.lastKind = kind;
		},
	},
});
