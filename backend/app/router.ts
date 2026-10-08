import type { Application } from 'egg';

export default (app: Application) => {
  app.router.get('/api/health', app.controller.health.index);
};
