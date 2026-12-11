import 'reflect-metadata';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../src/config/config';
import { ReadinessService } from '../src/health/health';
import { DatabaseReadiness, schemaSafety } from '../src/database/database';
import { PaginationQueryDto } from '../src/common/dto';
import { validationPipe } from '../src/common/http';
test('configuration validates ports and ignores host overrides to enforce loopback', () => {
  assert.deepEqual(loadConfig({ PORT: '3999', HOST: '127.0.0.1', HOSTNAME: 'other' }),
    { port: 3999, host: '127.0.0.1', nodeEnv: 'development' });
  for (const PORT of ['0', '65536', '1.2', 'abc', '']) assert.throws(() => loadConfig({ PORT }));
  for(const env of [{HOSTNAME:'127.0.0.2'},{HOST:'0.0.0.0'},{HOST:'invalid.invalid',HOSTNAME:'0.0.0.0'}])assert.equal(loadConfig(env).host,'127.0.0.1');
  assert.throws(() => loadConfig({ NODE_ENV: 'prod' }));
});
test('DTO enforces limit and rejects unknown fields', async () => {
  const pipe = validationPipe();
  const metadata = { type: 'query' as const, metatype: PaginationQueryDto };
  assert.equal((await pipe.transform({ pageSize: '50' }, metadata) as PaginationQueryDto).pageSize, 50);
  for (const value of [{ pageSize: '101' }, { page: '0' }, { tenant_id: 'forged' }, { pageSize: '1.5' }]) {
    await assert.rejects(pipe.transform(value, metadata));
  }
});
test('DB missing, DB exceptions and shutdown all fail readiness', async () => {
  assert.equal(await new ReadinessService(new DatabaseReadiness()).check(), false);
  assert.equal(await new ReadinessService({ check: async () => { throw new Error('secret host'); } }).check(), false);
  const ready = new ReadinessService({ check: async () => true });
  assert.equal(await ready.check(), true);
  ready.beginShutdown();
  assert.equal(await ready.check(), false);
  assert.deepEqual(schemaSafety, { synchronize: false, migrationsRun: false, dropSchema: false });
});
