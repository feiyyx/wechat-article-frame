import { createRouter, createWebHistory, type RouterHistory } from 'vue-router';
import HomePage from '../page/home/home';
import NotFound from '../component/not-found';
import WorkspacePage from '../page/workspace/workspace';
import { navigation } from './navigation';
import EditorPage from '../page/editor/editor';
import EditorCompatibilityPage from '../page/editor-compat/editor-compat';
import PreviewPage from '../page/preview/preview';
import ArticlesPage from '../page/articles/articles';

const pages: Record<string, typeof HomePage | (() => Promise<{ default: typeof HomePage }>)> = {
	home: HomePage,
	editor: EditorPage,
	articles: ArticlesPage,
	templates: () => {
		return import('../page/templates/templates');
	},
	drafts: () => {
		return import('../page/drafts/drafts');
	},
};

export function createAppRouter(history: RouterHistory = createWebHistory('/')) {
	return createRouter({
		history,
		routes: [
			...navigation.map((item) => {
				return {
					path: item.path,
					name: item.key,
					component: pages[item.key] ?? WorkspacePage,
				};
			}),
			{ path: '/preview', name: 'preview', component: PreviewPage },
			{ path: '/preview/:id', name: 'article-preview', component: PreviewPage },
			{
				path: '/dev/editor-compatibility',
				name: 'editor-compatibility',
				component: EditorCompatibilityPage,
			},
			{ path: '/:pathMatch(.*)*', name: 'not-found', component: NotFound },
		],
		scrollBehavior: (to, from) => {
			if (
				to.path === '/editor' &&
				from.path === '/editor' &&
				(to.query.kind === 'template') === (from.query.kind === 'template')
			) {
				return false;
			}
			return { top: 0 };
		},
	});
}
