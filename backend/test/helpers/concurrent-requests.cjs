const { once } = require('node:events');

// Supertest stops a listener that it created as soon as its request completes.
// Concurrent requests share Egg's server, so the test must own its full lifetime.
async function concurrentRequests(app, requests) {
	const server = app.server;
	if (server.listening) {
		return Promise.all(requests());
	}
	server.listen(0, '127.0.0.1');
	await once(server, 'listening');
	try {
		const results = await Promise.allSettled(requests());
		return results.map((result) => {
			if (result.status === 'rejected') {
				throw result.reason;
			}
			return result.value;
		});
	} finally {
		await new Promise((resolve, reject) => {
			return server.close((error) => {
				if (error) {
					reject(error);
				} else {
					resolve();
				}
			});
		});
	}
}
module.exports = { concurrentRequests };
