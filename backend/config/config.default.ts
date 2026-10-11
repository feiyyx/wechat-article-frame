import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import type {
	EggAppInfo,
	EggAppConfig,
	PowerPartial,
	Context,
} from 'egg';
import { respondApiError } from '../app/lib/api-response-error';

export default (appInfo: EggAppInfo) => {
	const directory = process.env.DATA_DIR ?? resolve(appInfo.baseDir, '../data');
	const config: PowerPartial<EggAppConfig> = {
		keys: process.env.APP_KEYS ?? randomUUID(),
		cluster: {
			listen: {
				port: Number(process.env.PORT ?? 7001),
				hostname: process.env.HOST ?? '127.0.0.1',
			},
		},
		middleware: ['apiResponse'],
		bodyParser: { jsonLimit: '8mb' },
		onerror: {
			json(error: unknown, ctx: Context) {
				respondApiError(ctx, error);
			},
		},
		customLoader: {
			business: {
				directory: 'app/business',
				inject: 'ctx',
				caseStyle: 'lower',
			},
		},
		logger: {
			dir: resolve(directory, 'logs'),
			appLogName: 'application.log',
			coreLogName: 'core.log',
			agentLogName: 'agent.log',
			errorLogName: 'error.log',
		},
	};
	return { ...config, storage: { directory } };
};
