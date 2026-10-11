import 'egg';
import type HealthController from '../app/controller/health';
import type HealthBusiness from '../app/business/health';
import type RuntimeService from '../app/service/runtime';
import type ArticleController from '../app/controller/article';
import type ArticleBusiness from '../app/business/article';
import type ArticleService from '../app/service/article';
import type DraftController from '../app/controller/draft';
import type DraftBusiness from '../app/business/draft';
import type DraftService from '../app/service/draft';

declare module 'egg' {
	interface IController {
		draft: DraftController;
		article: ArticleController;
		health: HealthController;
	}
	interface IService {
		draft: DraftService;
		article: ArticleService;
		runtime: RuntimeService;
	}
	interface Context {
		business: { health: HealthBusiness; article: ArticleBusiness; draft: DraftBusiness };
	}
	interface EggAppConfig {
		storage: { directory: string };
	}
}
