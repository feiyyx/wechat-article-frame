import { defineComponent } from 'vue';
import { RouterView } from 'vue-router';
import AppHeader from './component/app-header';
import { useEditorBeforeUnload } from './component/editor/leave-guard.store';

export default defineComponent({
	name: 'App',
	setup() {
		useEditorBeforeUnload();
		return () => {
			return (
				<>
					<AppHeader />
					<main class="app-content">
						<RouterView />
					</main>
				</>
			);
		};
	},
});
