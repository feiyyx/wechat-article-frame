import { defineComponent } from 'vue';
import { RouterLink } from 'vue-router';
import UiState from './ui/state';

export default defineComponent({
	name: 'NotFound',
	setup() {
		return () => {
			return (
				<section class="empty-page">
					<h1>这个页面还不存在</h1>
					<UiState
						kind="error"
						title="页面未找到"
						description="请检查地址，或回到创作空间。"
					>
						<RouterLink to="/" class="button-secondary">
							返回首页
						</RouterLink>
					</UiState>
				</section>
			);
		};
	},
});
