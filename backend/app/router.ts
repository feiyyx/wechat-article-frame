import type { Application } from 'egg';

export default (app: Application) => {
	app.router.post('/api/archives/export', app.controller.archive.current);
	app.router.post('/api/archives/import', app.controller.archive.restore);
	app.router.get('/api/articles/:id/export', app.controller.archive.saved);
	app.router.post('/api/images', app.controller.image.upload);
	app.router.get('/api/images/:id/metadata', app.controller.image.metadata);
	app.router.get('/api/images/:id', app.controller.image.read);
	app.router.get('/api/health', app.controller.health.index);
	app.router.get('/api/csrf-token', app.controller.article.token);
	app.router.post('/api/articles', app.controller.article.create);
	app.router.get('/api/articles', app.controller.article.list);
	app.router.patch('/api/articles/:id/name', app.controller.article.rename);
	app.router.post('/api/articles/:id/duplicate', app.controller.article.duplicate);
	app.router.delete('/api/articles/:id', app.controller.article.delete);
	app.router.post('/api/articles/:id/restore', app.controller.article.restore);
	app.router.get('/api/articles/:id/drafts', app.controller.article.drafts);
	app.router.get('/api/articles/:id', app.controller.article.read);
	app.router.put('/api/articles/:id', app.controller.article.update);
	app.router.post('/api/drafts', app.controller.draft.create);
	app.router.get('/api/drafts', app.controller.draft.list);
	app.router.get('/api/drafts/:id', app.controller.draft.read);
	app.router.put('/api/drafts/:id', app.controller.draft.update);
	app.router.put('/api/drafts/:id/overwrite', app.controller.draft.overwrite);
	app.router.delete('/api/drafts/:id', app.controller.draft.delete);
	app.router.post('/api/drafts/:id/restore', app.controller.draft.restore);
};
