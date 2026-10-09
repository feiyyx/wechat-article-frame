import { createRouter, createWebHistory, type RouterHistory } from 'vue-router';
import HomePage from '../page/home/home';
import NotFound from '../component/not-found';
import WorkspacePage from '../page/workspace/workspace';
import { navigation } from './navigation';
import EditorPage from '../page/editor/editor';
import EditorCompatibilityPage from '../page/editor-compat/editor-compat';
import PreviewPage from '../page/preview/preview';

const pages: Record<string, typeof HomePage> = {
  home: HomePage,
  editor: EditorPage,
  preview: PreviewPage,
};

export function createAppRouter(history: RouterHistory = createWebHistory('/')) {
  return createRouter({
    history,
    routes: [
      ...navigation.map((item) => ({
        path: item.path,
        name: item.key,
        component: pages[item.key] ?? WorkspacePage,
      })),
      {
        path: '/dev/editor-compatibility',
        name: 'editor-compatibility',
        component: EditorCompatibilityPage,
      },
      { path: '/:pathMatch(.*)*', name: 'not-found', component: NotFound },
    ],
    scrollBehavior: () => ({ top: 0 }),
  });
}
