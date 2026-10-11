import 'egg';
import type HealthController from '../app/controller/health';
import type HealthBusiness from '../app/business/health';
import type RuntimeService from '../app/service/runtime';
import type ArticleController from '../app/controller/article';
import type ArticleBusiness from '../app/business/article';
import type ArticleService from '../app/service/article';

declare module 'egg' {
	interface IController {
		article: ArticleController;
		health: HealthController;
	}
	interface IService {
		article: ArticleService;
		runtime: RuntimeService;
	}
	interface Context {
		business: { health: HealthBusiness; article: ArticleBusiness };
	}
	interface EggAppConfig {
		storage: { directory: string };
	}
}
