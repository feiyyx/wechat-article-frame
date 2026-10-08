import { defineComponent } from 'vue';
import { RouterLink } from 'vue-router';

export default defineComponent({
  name: 'AppHeader',
  setup() {
    return () => (
      <header class="app-header">
        <RouterLink to="/" class="brand" aria-label="文章工作台首页">
          <span class="brand-mark" aria-hidden="true">
            文
          </span>
          <span>文章工作台</span>
        </RouterLink>
        <span class="header-note">让排版更从容</span>
      </header>
    );
  },
});
