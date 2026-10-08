import 'egg';
import type HealthController from '../app/controller/health';
import type HealthBusiness from '../app/business/health';
import type RuntimeService from '../app/service/runtime';

declare module 'egg' {
  interface IController {
    health: HealthController;
  }
  interface IService {
    runtime: RuntimeService;
  }
  interface Context {
    business: { health: HealthBusiness };
  }
  interface EggAppConfig {
    storage: { directory: string };
  }
}
