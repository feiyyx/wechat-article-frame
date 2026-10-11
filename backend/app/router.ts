import type { Application } from 'egg';

export default (app: Application) => {
	app.router.get('/api/health', app.controller.health.index);
	app.router.get('/api/csrf-token', app.controller.article.token);
	app.router.post('/api/articles', app.controller.article.create);
	app.router.get('/api/articles', app.controller.article.list);
	app.router.patch('/api/articles/:id/name', app.controller.article.rename);
	app.router.get('/api/articles/:id', app.controller.article.read);
	app.router.put('/api/articles/:id', app.controller.article.update);
};
