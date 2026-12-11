import 'reflect-metadata';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { HealthController, ReadinessService } from '../../src/health/health';
import { DatabaseReadiness } from '../../src/database/database';
import { readFile } from 'node:fs/promises';
import { createConnection } from 'mysql2/promise';
import { RowDataPacket } from 'mysql2';
import { Test } from '@nestjs/testing';
import { APP_GUARD } from '@nestjs/core';
import request from 'supertest';
import { databaseSettings } from '../../src/config/database-config';
import { createMysqlDataSource, MysqlDatabase } from '../../src/database/mysql';
import { MysqlCommandStore } from '../../src/database/mysql-command-store';
import { IdempotentCommands } from '../../src/dandorak/domain/idempotency';
import { DandorakReadRepository } from '../../src/dandorak/read/read.repository';
import { DandorakReadService } from '../../src/dandorak/read/read.service';
import { DandorakReadController } from '../../src/dandorak/read/read.controller';
import { configureApp } from '../../src/application';
import { RequestWithId } from '../../src/common/http';
import { VerifiedPrincipal } from '../../src/auth/auth';
const principal: VerifiedPrincipal = { service: { id: 'test-ops', allowedDomains: ['dandorak'] }, user: { issuer: 'test-only-issuer', subject: 'test-user' } };
test('MySQL 9.4 existing-schema query, binding, exact values, transactions, HTTP read and DB shutdown', { timeout: 45000 }, async t => {
  assert.match(process.env.TEST_DATABASE_MANAGED_CONTAINER ?? '', /^platform-api-test-[a-f0-9]+$/);
  assert.equal(process.env.DB_HOST, '127.0.0.1'); assert.equal(process.env.DB_NAME, 'platform_api_test');
  const settings = databaseSettings({ ...process.env, NODE_ENV: 'production' }); assert.ok(settings);
  // Only this opt-in isolated fixture importer allows multiple statements/DDL.
  const bootstrap = await createConnection({ host: settings.host, port: settings.port, user: settings.user,
    password: settings.password, database: settings.database, allowPublicKeyRetrieval: true, multipleStatements: true });
  let db: MysqlDatabase | undefined;
  try {
    const [version] = await bootstrap.query<RowDataPacket[]>('SELECT VERSION() AS version');
    assert.match(String(version[0]?.version), /^9\.4\.0/);
    await bootstrap.query('SET FOREIGN_KEY_CHECKS=0');
    await bootstrap.query(await readFile('docs/schema/mysql-9.4.sql', 'utf8'));
    await bootstrap.query('SET FOREIGN_KEY_CHECKS=1');
    await bootstrap.execute('INSERT INTO district_master (province, district, minimum_order_amount, delivery_fee) VALUES (?, ?, ?, ?)', ['TEST_PROVINCE', 'TEST_DISTRICT', 50000, 10000]);
    await bootstrap.execute('INSERT INTO dandorak_checklist (name) VALUES (?)', ['TEST_CHECKLIST']);
    // Force a full password exchange instead of relying on a previously cached login.
    await bootstrap.query('FLUSH PRIVILEGES');
    db = new MysqlDatabase(settings);
    const repository = new DandorakReadRepository(db); const service = new DandorakReadService(repository);
    await t.test(
      'fresh password authentication and reconnection use an unencrypted DB session',
      async () => {
        const check = async (connection: MysqlDatabase) => {
          const rows = await connection.session((s) =>
            s.query<RowDataPacket[]>("SHOW SESSION STATUS LIKE 'Ssl_cipher'")
          );
          assert.equal(rows[0]?.Value, '');
          assert.equal(await connection.check(), true);
        };
        await check(db!);
        const incorrect = new MysqlDatabase({
          ...settings,
          password: 'synthetic-invalid-password',
        });
        try {
          assert.equal(await incorrect.check(), false);
        } finally {
          await incorrect.onApplicationShutdown();
        }
        await bootstrap.query('FLUSH PRIVILEGES');
        const reconnected = new MysqlDatabase(settings);
        try {
          await check(reconnected);
        } finally {
          await reconnected.onApplicationShutdown();
        }
      }
    );
    await t.test('physical metadata maps 38 supplied tables without schema synchronization', async () => {
      const source = createMysqlDataSource(settings);
      await source.initialize();
      try {
        assert.equal(source.entityMetadatas.length, 38);
        assert.equal(source.options.synchronize, false); assert.equal(source.options.migrationsRun, false);
        const entity = source.getMetadata('dandorak_item');
        assert.equal(entity.columns.find(c => c.propertyName === 'price')?.type, 'mediumint');
        assert.equal(source.getMetadata('order_payment_request').columns.find(c => c.propertyName === 'card_number_encrypted')?.isSelect, false);
      } finally { await source.destroy(); }
    });
    await t.test('actual bound query returns only explicit DTO fields and rejects injection', async () => {
      assert.deepEqual(await service.districtPolicy(principal, { province: 'TEST_PROVINCE', district: 'TEST_DISTRICT' }),
        { district: 'TEST_DISTRICT', deliveryFee: 10000, minimumOrderAmount: 50000 });
      assert.equal(await repository.districtPolicy("' OR 1=1 --", 'TEST_DISTRICT'), undefined);
      await assert.rejects(service.districtPolicy(undefined, { province: 'TEST_PROVINCE', district: 'TEST_DISTRICT' }));
      await assert.rejects(service.districtPolicy({ ...principal, service: { id: 'other', allowedDomains: ['other'] } },
        { province: 'TEST_PROVINCE', district: 'TEST_DISTRICT' }));
    });
    await t.test('BIGINT, DECIMAL and DATETIME remain exact strings', async () => {
      const rows = await db!.session(s => s.query<RowDataPacket[]>(
        "SELECT CAST(? AS SIGNED) AS big, CAST(? AS DECIMAL(18,4)) AS precise, CAST(? AS DATETIME) AS localDate",
        ['9007199254740993', '12345678901234.5678', '2026-12-10 15:00:00']));
      assert.equal(rows[0]?.big, '9007199254740993'); assert.equal(rows[0]?.precise, '12345678901234.5678');
      assert.equal(rows[0]?.localDate, '2026-12-10 15:00:00');
    });
    await t.test('transaction commits atomically and rolls back failed related writes', async () => {
      await db!.session(async s => {
        await s.query('INSERT INTO dandorak_checklist (name) VALUES (?)', ['TEST_COMMIT']);
      }, true);
      await assert.rejects(db!.session(async s => {
        await s.query('INSERT INTO dandorak_checklist (name) VALUES (?)', ['TEST_ROLLBACK']);
        throw new Error('fixture failure');
      }, true));
      const rows = await db!.session(s => s.query<RowDataPacket[]>(
        'SELECT name FROM dandorak_checklist WHERE name IN (?, ?) ORDER BY name', ['TEST_COMMIT', 'TEST_ROLLBACK']));
      assert.deepEqual(rows.map(r => r.name), ['TEST_COMMIT']);
    });
    await t.test('HTTP Controller → Service → Repository → actual MySQL uses envelope and DTO validation', async () => {
      // Test-only verified principal adapter. No test issuer or bypass is included in production.
      const module = await Test.createTestingModule({ controllers: [DandorakReadController], providers: [
        { provide: DandorakReadService, useValue: service },
        { provide: APP_GUARD, useValue: { canActivate: (context: { switchToHttp(): { getRequest(): RequestWithId } }) => {
          context.switchToHttp().getRequest().principal = principal; return true;
        } } }
      ] }).compile();
      const app = module.createNestApplication({ logger: false }); configureApp(app); await app.init();
      try {
        const response = await request(app.getHttpServer()).get('/api/v1/dandorak/customer/district-policy')
          .query({ province: 'TEST_PROVINCE', district: 'TEST_DISTRICT' }).expect(200);
        assert.deepEqual(response.body.data, { district: 'TEST_DISTRICT', deliveryFee: 10000, minimumOrderAmount: 50000 });
        assert.equal(response.body.requestId, response.headers['x-request-id']);
        const invalid = await request(app.getHttpServer()).get('/api/v1/dandorak/customer/district-policy')
          .query({ province: 'TEST_PROVINCE', district: 'TEST_DISTRICT', admin: 'true' }).expect(400);
        assert.equal(invalid.body.error.code, 'INVALID_REQUEST');
      } finally { await app.close(); }
    });
    await t.test('query timeout is bounded and pool remains usable afterwards', async () => {
      const started = Date.now();
      await assert.rejects(db!.session(async s => {
        // Exercise the client deadline separately from MySQL's server-side SELECT timeout.
        await s.query('SET SESSION max_execution_time = 0');
        return s.query('SELECT SLEEP(5)');
      }));
      assert.ok(Date.now() - started < 3500);
      assert.equal(await db!.check(), true);
    });
    await t.test('missing required schema and lost connection fail DB readiness', async () => {
      assert.equal(await db!.check(), true);
      await bootstrap.query('RENAME TABLE dandorak_checklist TO test_missing_checklist');
      try { assert.equal(await db!.check(), false); }
      finally { await bootstrap.query('RENAME TABLE test_missing_checklist TO dandorak_checklist'); }
      assert.equal(await db!.check(), true);
    });
    await t.test('real unique-key reservation serializes retries and survives a connection restart', async () => {
      const commands = new IdempotentCommands(new MysqlCommandStore(db!));
      const options = { identity: { serviceId: 'test-ops', subject: 'test-user', action: 'DDK-064', resourceKey: 'test-only' },
        key: 'mysql-retry-1', input: { version: '1', total: '10000' }, authorize: async () => {},
        work: async (tx: import('../../src/database/mysql-command-store').MysqlCommandTransaction) => {
          await tx.sql.query('INSERT INTO dandorak_checklist (name) VALUES (?)', ['TEST_IDEMPOTENT']);
          return { id: 'test-result', totalAmount: '10000' };
        } };
      const results = await Promise.all(Array.from({ length: 4 }, () => commands.execute(options)));
      assert.equal(results.filter(result => !result.replayed).length, 1);
      const rows = await db!.session(s => s.query<RowDataPacket[]>(
        'SELECT COUNT(*) AS count FROM dandorak_checklist WHERE name = ?', ['TEST_IDEMPOTENT']));
      assert.equal(rows[0]?.count, '1');
      const restarted = new MysqlDatabase(settings);
      try {
        assert.equal((await new IdempotentCommands(new MysqlCommandStore(restarted)).execute(options)).replayed, true);
        await assert.rejects(commands.execute({ ...options, input: { version: '2', total: '10000' } }), { code: 'CONFLICT' });
      } finally { await restarted.onApplicationShutdown(); }
    });
    await t.test('real transaction failure removes the reservation and all related writes', async () => {
      const commands = new IdempotentCommands(new MysqlCommandStore(db!));
      const options = { identity: { serviceId: 'test-ops', subject: 'test-user', action: 'DDK-064', resourceKey: 'test-rollback' },
        key: 'mysql-failure-1', input: {}, authorize: async () => {} };
      await assert.rejects(commands.execute({ ...options, work: async tx => {
        await tx.sql.query('INSERT INTO dandorak_checklist (name) VALUES (?)', ['TEST_ATOMIC_ROLLBACK']);
        throw new Error('test failure');
      } }));
      const rows = await db!.session(s => s.query<RowDataPacket[]>(
        'SELECT COUNT(*) AS count FROM dandorak_checklist WHERE name = ?', ['TEST_ATOMIC_ROLLBACK']));
      assert.equal(rows[0]?.count, '0');
      assert.equal((await commands.execute({ ...options, work: async () => ({ ok: true }) })).replayed, false);
    });
    await t.test('pool limit rejects excess callers without an unbounded queue', async () => {
      let enter!: () => void; let release!: () => void;
      const entered = new Promise<void>(resolve => { enter = resolve; });
      const barrier = new Promise<void>(resolve => { release = resolve; });
      let count = 0;
      const held = Array.from({ length: 10 }, () => db!.session(async () => {
        if (++count === 10) enter();
        await barrier;
      }));
      try {
        await entered;
        const started = Date.now();
        await assert.rejects(db!.session(s => s.query('SELECT 1')));
        assert.ok(Date.now() - started < 1000);
      } finally { release(); await Promise.all(held); }
    });
    await t.test('actual DB stop changes HTTP readiness 200 to 503 while live remains 200', async () => {
      const module = await Test.createTestingModule({ controllers: [HealthController], providers: [ReadinessService,
        { provide: DatabaseReadiness, useValue: { check: () => db!.check() } }
      ] }).compile();
      const app = module.createNestApplication({ logger: false }); configureApp(app); await app.init();
      try {
        await request(app.getHttpServer()).get('/health/ready').expect(200);
        const dockerEnv = { ...process.env };
        for (const key of Object.keys(dockerEnv)) if (key.startsWith('DOCKER_')) delete dockerEnv[key];
        execFileSync('docker', ['--host=unix:///var/run/docker.sock', 'stop', '--time=5', process.env.TEST_DATABASE_MANAGED_CONTAINER!],
          { env: dockerEnv, stdio: 'ignore' });
        await request(app.getHttpServer()).get('/health/ready').expect(503);
        await request(app.getHttpServer()).get('/').expect(503);
        await request(app.getHttpServer()).get('/health/live').expect(200);
      } finally { await app.close(); }
    });
  } finally {
    if (db) await db.onApplicationShutdown();
    try { await bootstrap.end(); } catch { /* expected after managed-container outage test */ }
  }
});
