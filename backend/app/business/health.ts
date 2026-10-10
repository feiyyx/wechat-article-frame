import { Service } from 'egg';

// The custom context loader supplies the same request context as Controller
// and Service. Extending Egg's base class gives access to injected services.
export default class HealthBusiness extends Service {
	async check(detail: 'basic' | 'full') {
		const runtime = await this.service.runtime.inspect();
		return {
			service: 'wechat-article-frame',
			status: 'ok' as const,
			checkedAt: runtime.checkedAt,
			...(detail === 'full'
				? {
						runtime: {
							nodeVersion: runtime.nodeVersion,
							uptimeSeconds: runtime.uptimeSeconds,
						},
					}
				: {}),
		};
	}
}
