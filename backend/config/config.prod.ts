import { resolve } from 'node:path';
import type { EggAppInfo, EggAppConfig, PowerPartial } from 'egg';

export default (appInfo: EggAppInfo) => {
	const directory = process.env.DATA_DIR ?? resolve(appInfo.baseDir, '../data');
	const publicDirectory = resolve(
		process.env.PUBLIC_DIR ?? resolve(appInfo.baseDir, '../../frontend/dist'),
	);
	const config: PowerPartial<EggAppConfig> = {
		middleware: ['apiResponse', 'webClient'],
		rundir: resolve(directory, 'run'),
		static: {
			prefix: '/',
			dir: publicDirectory,
			dynamic: false,
			preload: true,
			maxAge: 0,
			filter: (file: string) => {
				return file.startsWith('assets/') || file === 'favicon.svg';
			},
		},
	};
	return { ...config, webClient: { indexFile: resolve(publicDirectory, 'index.html') } };
};
