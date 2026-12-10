import 'reflect-metadata';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Controller, Get, INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp, openApi } from '../src/application';
import { DatabaseReadiness } from '../src/database/database';
// Test-only endpoint; never included in the application or shipped API contract.
@Controller('dandorak/test-protected')
class ProtectedController {
  @Get() get(): object { return { secret: true }; }
}
async function fixture(probe: () => Promise<boolean>): Promise<INestApplication> {
  const module = await Test.createTestingModule({ imports: [AppModule], controllers: [ProtectedController] })
    .overrideProvider(DatabaseReadiness).useValue({ check: probe }).compile();
  const app = module.createNestApplication({ logger: false });
  configureApp(app);
  await app.init();
  return app;
}
test('HTTP health transitions and root readiness match without internal disclosure', async () => {
  let healthy = true;
  const app = await fixture(async () => { if (!healthy) throw new Error('db-password-private'); return true; });
  try {
    for (const path of ['/', '/health/ready', '/health/live']) {
      const response = await request(app.getHttpServer()).get(path).expect(200);
      assert.deepEqual(response.body, { status: 'ok' });
      assert.match(response.headers['x-request-id'] as string, /^[a-f0-9-]{36}$/);
    }
    healthy = false;
    for (const path of ['/', '/health/ready']) {
      const response = await request(app.getHttpServer()).get(path).expect(503);
      assert.equal(response.body.error.code, 'NOT_READY');
      assert.equal(response.body.error.requestId, response.headers['x-request-id']);
      assert.ok(!JSON.stringify(response.body).includes('db-password'));
    }
    await request(app.getHttpServer()).get('/health/live').expect(200);
    const contract = openApi(app);
    assert.ok(contract.paths['/health/ready']);
    assert.ok(contract.paths['/']);
    assert.equal(contract.paths['/api/v1/health/live'], undefined);
  } finally { await app.close(); }
});
test('unconfigured authentication rejects forged identity headers and tokens', async () => {
  const app = await fixture(async () => true);
  try {
    for (const headers of [{}, { authorization: 'Bearer fabricated', user_id: 'other-user', project_id: 'ops', tenant_id: 'other-site' }]) {
      const response = await request(app.getHttpServer()).get('/api/v1/dandorak/test-protected').set(headers).expect(401);
      assert.equal(response.body.error.code, 'UNAUTHENTICATED');
      assert.equal(response.body.secret, undefined);
    }
  } finally { await app.close(); }
});
