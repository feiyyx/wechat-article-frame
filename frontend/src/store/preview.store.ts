import { defineStore } from 'pinia';
import { getPreviewDevice } from '../component/preview/devices';

export const usePreviewSettingsStore = defineStore('preview-settings', {
	state: () => {
		return { deviceId: 'iphone-14' };
	},
	getters: {
		device: (state) => {
			return getPreviewDevice(state.deviceId);
		},
	},
	actions: {
		selectDevice(id: string) {
			this.deviceId = getPreviewDevice(id).id;
		},
	},
});
