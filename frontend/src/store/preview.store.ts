import { defineStore } from 'pinia';
import { getPreviewDevice } from '../component/preview/devices';

export const previewOpenStorageKey = 'wechat-article-frame:editor-preview-open';

function savedPreviewOpen(): boolean {
	try {
		return window.localStorage.getItem(previewOpenStorageKey) === 'true';
	} catch {
		return false;
	}
}

export const usePreviewSettingsStore = defineStore('preview-settings', {
	state: () => {
		return { deviceId: 'iphone-14', editorPreviewOpen: savedPreviewOpen() };
	},
	getters: {
		device: (state) => {
			return getPreviewDevice(state.deviceId);
		},
	},
	actions: {
		toggleEditorPreview() {
			this.editorPreviewOpen = !this.editorPreviewOpen;
			try {
				window.localStorage.setItem(previewOpenStorageKey, String(this.editorPreviewOpen));
			} catch {
				// A blocked or full browser storage must not prevent opening the preview.
			}
		},
		selectDevice(id: string) {
			this.deviceId = getPreviewDevice(id).id;
		},
	},
});
