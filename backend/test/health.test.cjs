const assert = require('node:assert/strict');
const { describe, before, after, afterEach, it: test } = require('mocha');
const { mkdtempSync, rmSync, existsSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const mm = require('egg-mock');

describe('health API interface checks', () => {
  let directory;
  let app;
  let originalDirectory;
  before(async () => {
    originalDirectory = process.env.DATA_DIR;
    directory = mkdtempSync(path.join(tmpdir(), 'wechat-health-'));
    process.env.DATA_DIR = directory;
    app = mm.app({
      baseDir: path.resolve(__dirname, '../dist'),
      framework: 'egg',
      env: 'unittest',
    });
    await app.ready();
  });
  afterEach(() => mm.restore());
  after(async () => {
    try {
      if (app) {
        await app.close();
        assert.equal(app.server?.listening ?? false, false);
      }
    } finally {
      if (originalDirectory === undefined) delete process.env.DATA_DIR;
      else process.env.DATA_DIR = originalDirectory;
      if (directory) {
        rmSync(directory, { recursive: true, force: true });
        assert.equal(existsSync(directory), false);
      }
    }
  });

  test('health endpoint returns the service state without internal paths', async () => {
    const response = await app.httpRequest().get('/api/health').expect(200);
    assert.equal(response.body.success, true);
    assert.equal(response.body.data.service, 'wechat-article-frame');
    assert.equal(response.body.data.status, 'ok');
    assert.ok(Number.isFinite(Date.parse(response.body.data.checkedAt)));
    assert.equal(response.body.data.runtime, undefined);
    assert.equal(JSON.stringify(response.body).includes(directory), false);
    assert.equal(response.headers['cache-control'], 'no-store');
  });

  test('request-scoped injection shares Context and uses the substituted Service', async () => {
    const options = { mockCtxStorage: false, reuseCtxStorage: false };
    const ctx = app.mockContext({}, options);
    assert.equal(ctx.business.health.ctx, ctx);
    assert.equal(ctx.business.health.service.runtime, ctx.service.runtime);
    assert.equal(ctx.business.health, ctx.business.health);
    assert.ok(ctx.business.health !== app.mockContext({}, options).business.health);

    app.mockService('runtime', 'inspect', async () => ({
      checkedAt: '2026-10-08T12:00:00.000Z',
      nodeVersion: 'injected',
      uptimeSeconds: 42,
    }));
    const response = await app.httpRequest().get('/api/health?detail=full').expect(200);
    assert.equal(response.body.data.checkedAt, '2026-10-08T12:00:00.000Z');
    assert.deepEqual(response.body.data.runtime, { nodeVersion: 'injected', uptimeSeconds: 42 });
  });

  test('invalid query parameters have a consistent 400 response', async () => {
    for (const query of ['detail=unknown', 'unexpected=value']) {
      const response = await app.httpRequest().get(`/api/health?${query}`).expect(400);
      assert.equal(response.body.success, false);
      assert.equal(response.body.error.code, 'INVALID_PARAMETER');
      assert.ok(response.body.error.details.length > 0);
    }
  });

  test('service exceptions produce 500 without exposing the exception', async () => {
    app.mockService('runtime', 'inspect', async () => {
      throw new Error('private-service-error');
    });
    const response = await app.httpRequest().get('/api/health').expect(500);
    assert.deepEqual(response.body, {
      success: false,
      error: { code: 'INTERNAL_ERROR', message: '服务暂时无法完成请求，请稍后重试。' },
    });
    assert.equal(JSON.stringify(response.body).includes('private-service-error'), false);
  });

  test('unknown API routes return a JSON 404', async () => {
    const response = await app.httpRequest().get('/api/missing').expect(404);
    assert.equal(response.body.success, false);
    assert.equal(response.body.error.code, 'NOT_FOUND');
  });
});
