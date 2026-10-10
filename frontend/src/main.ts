import { createApp, type App as VueApp } from 'vue';
import { acceptHMRUpdate, createPinia } from 'pinia';
import App from './app';
import { createAppRouter } from './router';
import { useWorkspaceStore } from './store/workspace.store';
import './styles.scss';
import './component/ui/ui.scss';

const pinia = createPinia();
let app: VueApp | undefined;

function mount() {
	app?.unmount();
	app = createApp(App);
	app.use(pinia);
	app.use(createAppRouter());
	app.mount('#app');
}

mount();

// TSX does not use vue-loader's SFC HMR. Remount updated routes/components,
// retaining the Pinia instance so editing the view does not reset its state.
if (module.hot) {
	module.hot.accept(['./app', './router'], mount);
	// Pinia's helper expects the updated exports and a persistent data object.
	// Webpack's dependency callback supplies neither, so provide them explicitly.
	module.hot.accept('./store/workspace.store', () => {
		acceptHMRUpdate(useWorkspaceStore, {
			data: { pinia },
			invalidate: () => {
				return window.location.reload();
			},
		})({ useWorkspaceStore });
	});
	module.hot.dispose(() => {
		return app?.unmount();
	});
}
