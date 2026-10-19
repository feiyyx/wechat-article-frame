import { readFileSync } from 'node:fs';
import type { Context } from 'egg';

export function clientRoute(path: string) {
	return (
		path === '/' ||
		path === '/index.html' ||
		/^\/(?:articles|drafts|templates|editor|preview)\/?$/.test(path) ||
		/^\/preview\/[^/.][^/]*\/?$/.test(path) ||
		path === '/dev/editor-compatibility'
	);
}
export default (options: { indexFile: string }) => {
	// A missing production build must fail startup instead of serving a partially working editor.
	const index = readFileSync(options.indexFile);
	return async (ctx: Context, next: () => Promise<void>) => {
		await next();
		if (
			ctx.status !== 404 ||
			ctx.body ||
			!['GET', 'HEAD'].includes(ctx.method) ||
			!clientRoute(ctx.path) ||
			!ctx.accepts('html')
		) {
			return;
		}
		ctx.status = 200;
		ctx.type = 'html';
		ctx.set('Cache-Control', 'no-store');
		ctx.body = index;
	};
};
