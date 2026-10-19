import 'egg';
import type TemplateController from '../app/controller/template';
import type TemplateBusiness from '../app/business/template';
import type TemplateService from '../app/service/template';
import type HealthController from '../app/controller/health';
import type HealthBusiness from '../app/business/health';
import type RuntimeService from '../app/service/runtime';
import type ArticleController from '../app/controller/article';
import type ArticleBusiness from '../app/business/article';
import type ArticleService from '../app/service/article';
import type DraftController from '../app/controller/draft';
import type DraftBusiness from '../app/business/draft';
import type DraftService from '../app/service/draft';
import type ImageController from '../app/controller/image';
import type ImageBusiness from '../app/business/image';
import type ImageService from '../app/service/image';
import type ArchiveController from '../app/controller/archive';
import type ArchiveBusiness from '../app/business/archive';
import type ArchiveService from '../app/service/archive';

declare module 'egg' {
	interface IController {
		template: TemplateController;
		archive: ArchiveController;
		image: ImageController;
		draft: DraftController;
		article: ArticleController;
		health: HealthController;
	}
	interface IService {
		template: TemplateService;
		archive: ArchiveService;
		image: ImageService;
		draft: DraftService;
		article: ArticleService;
		runtime: RuntimeService;
	}
	interface Context {
		business: {
			template: TemplateBusiness;
			archive: ArchiveBusiness;
			health: HealthBusiness;
			article: ArticleBusiness;
			draft: DraftBusiness;
			image: ImageBusiness;
		};
	}
	interface EggAppConfig {
		storage: { directory: string };
		webClient: { indexFile: string };
	}
}
