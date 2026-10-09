import { defineComponent } from 'vue';
import { RouterLink } from 'vue-router';
import { useAppHeader } from './app-header.store';

export default defineComponent({
  name: 'AppHeader',
  setup() {
    const { navigation, route } = useAppHeader();
    return () => (
      <header class="app-header">
        <RouterLink to="/" class="brand" aria-label="文章工作台首页">
          <span class="brand-mark" aria-hidden="true">
            文
          </span>
          <span>文章工作台</span>
        </RouterLink>
        <nav class="site-navigation" aria-label="功能导航">
          {navigation.map((item) => (
            <RouterLink
              key={item.key}
              to={item.path}
              data-nav={item.key}
              class={['navigation-link', { 'is-active': route.name === item.key }]}
            >
              {item.label}
            </RouterLink>
          ))}
        </nav>
      </header>
    );
  },
});
