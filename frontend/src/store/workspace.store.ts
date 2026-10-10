import { defineStore } from 'pinia';

const defaultName = '我的创作空间';

export const useWorkspaceStore = defineStore('workspace', {
	state: () => {
		return { name: defaultName };
	},
	getters: {
		displayName: (state) => {
			return state.name.trim() || defaultName;
		},
	},
	actions: {
		setName(name: string) {
			this.name = name;
		},
		resetName() {
			this.name = defaultName;
		},
	},
});
