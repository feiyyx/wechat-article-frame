const http = require('node:http');

function checkHealth({
	port = Number(process.env.PORT ?? 7001),
	hostname = process.env.HOST?.includes(':') ? '::1' : '127.0.0.1',
	timeout = 2000,
} = {}) {
	return new Promise((resolve, reject) => {
		const request = http.get(
			{
				hostname,
				port,
				path: '/api/health',
				timeout,
			},
			(response) => {
				let body = '';
				response.setEncoding('utf8');
				response.on('data', (chunk) => {
					body += chunk;
					if (body.length > 8192) {
						reject(new Error('health response too large'));
						response.destroy();
						request.destroy();
					}
				});
				response.on('end', () => {
					try {
						const parsed = JSON.parse(body);
						if (
							response.statusCode !== 200 ||
							parsed.success !== true ||
							parsed.data?.service !== 'wechat-article-frame' ||
							parsed.data?.status !== 'ok'
						) {
							throw new Error('unhealthy response');
						}
						resolve();
					} catch (error) {
						reject(error);
					}
				});
				response.on('error', reject);
			},
		);
		request.on('timeout', () => {
			reject(new Error('health request timed out'));
			request.destroy();
		});
		request.on('error', reject);
	});
}
if (require.main === module) {
	checkHealth().catch(() => {
		process.exitCode = 1;
	});
}
module.exports = { checkHealth };
