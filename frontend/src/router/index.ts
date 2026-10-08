import { createRouter, createWebHistory } from 'vue-router';
import HomePage from '../page/home/home';
import NotFound from '../component/not-found';

export function createAppRouter() {
  return createRouter({
    history: createWebHistory('/'),
    routes: [
      { path: '/', name: 'home', component: HomePage },
      { path: '/:pathMatch(.*)*', name: 'not-found', component: NotFound },
    ],
    scrollBehavior: () => ({ top: 0 }),
  });
}
