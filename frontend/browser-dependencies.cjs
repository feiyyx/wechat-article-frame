// Shared policy and presentation rules run in a browser. Reject server-only
// modules on every graph edge, including those in lazily loaded chunks.
class BrowserDependencies {
	apply(compiler) {
		compiler.hooks.normalModuleFactory.tap('BrowserDependencies', (factory) => {
			factory.hooks.beforeResolve.tap('BrowserDependencies', (data) => {
				const request = data.request.split('!').pop().replaceAll('\\', '/').split('?')[0];
				if (
					/^(?:node:)?fs(?:\/|$)|^(?:sharp|jsdom)(?:\/|$)|\/node_modules\/(?:sharp|jsdom)\//.test(
						request,
					)
				) {
					throw new Error(
						`浏览器构建不能引入服务端依赖 ${request}。请改用 backend/shared 中的纯规则。`,
					);
				}
			});
		});
	}
}
module.exports = { BrowserDependencies };
