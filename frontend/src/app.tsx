import { defineComponent } from 'vue';
import { RouterView } from 'vue-router';
import AppHeader from './component/app-header';

export default defineComponent({
	name: 'App',
	setup() {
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
