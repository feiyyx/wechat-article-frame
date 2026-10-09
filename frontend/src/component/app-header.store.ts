import { computed, watch } from 'vue';
import { useRoute } from 'vue-router';
import { getPageTitle, navigation } from '../router/navigation';

export function useAppHeader() {
  const route = useRoute();
  const title = computed(() => getPageTitle(route.name, route.query.kind));
  watch(
    title,
    (value) => {
      document.title = `${value} · 文章工作台`;
    },
    { immediate: true },
  );
  return { navigation, route };
}
