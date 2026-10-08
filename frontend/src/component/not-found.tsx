import { defineComponent } from 'vue';
import { RouterLink } from 'vue-router';

export default defineComponent({
  name: 'NotFound',
  setup() {
    return () => (
      <section class="empty-page">
        <span class="eyebrow">404</span>
        <h1>这个页面还不存在</h1>
        <p>请检查地址，或回到创作空间。</p>
        <RouterLink to="/" class="button-secondary">
          返回首页
        </RouterLink>
      </section>
    );
  },
});
