import { seedLegacy, exerciseLegacy } from './s7/mysql.js';
import { marketingAccounts, seedMarketing, exerciseMarketing } from './s6/mysql.js';
import { financeAccounts, exerciseFinance, seedFinance } from './s5/mysql.js';
import { orderAccounts, exerciseOrders, seedOrders } from './s4/mysql.js';
import { pushAccounts, exercisePush, seedPush } from './s3/mysql.js';
import { reference } from './s2/compatibility.js';
import { accounts } from './s2/client.js';
import { exercise } from './s2/mysql.js';
import { signed } from './contracts/dandorak_web/cases.js';
import { readFileSync } from 'node:fs';
import { reads } from '../src/internal/routes.js';
import { checkReads } from './contracts/dandorak_web/mysql.js';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { start, token, cleanEnv } from './sandbox.js';

// Keep the HTTP event loop responsive while the two negative startup checks run.
async function expectStartupFailure(env) {
  await assert.rejects(
    promisify(execFile)(process.execPath, ['src/internal/main.js'], {
      env: { ...cleanEnv, ...env },
      timeout: 15000
    }),
    (err) => err.code === 1 && !err.signal
  );
}

export async function isolation(fixture, temp, api, web, credentials, report) {
  const { db, port } = fixture;
  const secret = token();
  const account = { service: 'web', token: token(), signingKey: token(), scopes: ['operation:read'] };
  const webAccount = {
    tenant: 'tenant',
    service: 'web-fixture',
    token: token(),
    signingKey: token(),
    scopes: reads.map((r) => r.scope)
  };
  const key = token();
  const path = '/v1/operations/' + key;
  // This schema exists exclusively inside the disposable test container.
  await db.query('CREATE DATABASE internal_fixture');
  await db.query(`CREATE TABLE internal_fixture.tenapi_operation_receipts (
    service_id VARBINARY(96), tenant_id VARBINARY(96), subject_id VARBINARY(96),
    operation_key VARBINARY(128), status VARCHAR(16) NOT NULL,
    PRIMARY KEY(service_id,tenant_id,subject_id,operation_key))`);
  await db.execute(
    "INSERT INTO internal_fixture.tenapi_operation_receipts VALUES ('web','tenant','owner',?,'COMMITTED')",
    [key]
  );
  await db.query("CREATE USER 'observer'@'%' IDENTIFIED BY ?", [secret]);
  await db.query('USE internal_fixture');
  await db.query('SET FOREIGN_KEY_CHECKS=0');
  const seed = readFileSync(new URL('./contracts/dandorak_web/fixture.sql', import.meta.url), 'utf8');
  for (const statement of seed.split(/;\s*\n/)) if (statement.trim()) await db.query(statement);
  await db.query('SET FOREIGN_KEY_CHECKS=1');
  await db.query("GRANT SELECT ON internal_fixture.* TO 'observer'@'%'");
  const env = {
    INTERNAL_DB_USER: 'observer',
    INTERNAL_DB_PASSWORD: secret,
    INTERNAL_DB_PUBLIC_KEY_FILE: temp + '/mysql.pub',
    INTERNAL_POOL_LIMIT: '1',
    INTERNAL_DB_PORT: String(port),
    INTERNAL_DB_NAME: 'internal_fixture',
    INTERNAL_CLIENTS: JSON.stringify([account, webAccount])
  };
  report.phase = 'seed-s2';
  const s2 = accounts(token);
  const writerPassword = token();
  const schema = readFileSync(new URL('./s2/schema.sql', import.meta.url), 'utf8');
  for (const statement of schema.split(/;\s*\n/)) if (statement.trim()) await db.query(statement);
  await db.query("CREATE USER 'writer'@'%' IDENTIFIED BY ?", [writerPassword]);
  await db.query("GRANT SELECT ON internal_fixture.* TO 'writer'@'%'");
  for (const table of [
    'tenapi_operation_receipts',
    'ingredient',
    'ingredient_price',
    'ingredient_unit_conversion',
    'recipe',
    'recipe_item',
    'vendor_master',
    'vendor_keyword',
    'dandorak_schedule'
  ]) {
    await db.query('GRANT INSERT,UPDATE,DELETE ON internal_fixture.' + table + " TO 'writer'@'%'");
  }
  report.phase = 'seed-s3';
  const s3 = pushAccounts(token);
  const pushPassword = token();
  await seedPush(db);
  await db.query("CREATE USER 'push'@'%' IDENTIFIED BY ?", [pushPassword]);
  await db.query("GRANT SELECT ON internal_fixture.* TO 'push'@'%'");
  for (const table of ['push_jobs', 'push_subscriptions', 'push_message_logs', 'tenapi_operation_receipts'])
    await db.query('GRANT INSERT,UPDATE ON internal_fixture.' + table + " TO 'push'@'%'");
  report.phase = 'seed-s4';
  const s4 = orderAccounts(token);
  const versionClient = {
    service: 'orderEdit',
    tenant: 'tenant',
    scopes: ['W015:read', 'order:version'],
    token: token(),
    signingKey: token()
  };
  s4.push(versionClient);
  const ordersPassword = token();
  await seedOrders(db);
  await db.query("CREATE USER 'orders'@'%' IDENTIFIED BY ?", [ordersPassword]);
  await db.query("GRANT SELECT ON internal_fixture.* TO 'orders'@'%'");
  for (const table of [
    'tenapi_order_gate',
    'tenapi_order_versions',
    'tenapi_order_events',
    'tenapi_operation_receipts',
    'marketing_result',
    'order_availability',
    'dandorak_order_header',
    'dandorak_order_detail',
    'dandorak_quote_header',
    'dandorak_quote_detail',
    'order_payment_request'
  ])
    await db.query('GRANT INSERT,UPDATE,DELETE ON internal_fixture.' + table + " TO 'orders'@'%'");
  report.phase = 'seed-s5';
  const s5 = financeAccounts(token),
    financePassword = token();
  await seedFinance(db);
  await db.query("CREATE USER 'finance'@'%' IDENTIFIED BY ?", [financePassword]);
  for (const [rights, tables] of [
    [
      'SELECT',
      'banks dandorak_order_header dandorak_order_detail dandorak_item order_payment_request dandorak_client'
    ],
    ['SELECT,UPDATE', 'tenapi_order_gate dandorak_quote_header'],
    ['INSERT', 'tenapi_order_events'],
    ['SELECT,INSERT', 'tenapi_transfer_exports'],
    [
      'SELECT,INSERT,UPDATE',
      'tenapi_operation_receipts dandorak_ledger deposit_requests card_approval_details tax_invoice_sales settle_remained'
    ],
    ['SELECT,DELETE', 'tenapi_recipient_access'],
    ['SELECT,INSERT,UPDATE,DELETE', 'recipients recipient_aliases dandorak_payment_order_map']
  ])
    for (const table of tables.split(' '))
      await db.query('GRANT ' + rights + ' ON internal_fixture.' + table + " TO 'finance'@'%'");
  report.phase = 'seed-s6';
  const s6 = marketingAccounts(token),
    marketingPassword = token();
  await seedMarketing(db, marketingPassword);
  report.phase = 'seed-s7';
  const legacy = await seedLegacy(db);
  const candidate = {
    INTERNAL_LEGACY_SMS_ENABLED: 'true',
    INTERNAL_LEGACY_SMS_DB_USER: 'legacy_sms',
    INTERNAL_LEGACY_SMS_DB_PASSWORD: legacy.password,
    INTERNAL_MARKETING_ENABLED: 'true',
    INTERNAL_MARKETING_DB_USER: 'marketing',
    INTERNAL_MARKETING_DB_PASSWORD: marketingPassword,
    INTERNAL_MARKETING_POOL_LIMIT: '3',
    INTERNAL_FINANCE_ENABLED: 'true',
    INTERNAL_FINANCE_DB_USER: 'finance',
    INTERNAL_FINANCE_DB_PASSWORD: financePassword,
    INTERNAL_FINANCE_POOL_LIMIT: '4',
    INTERNAL_ORDERS_ENABLED: 'true',
    INTERNAL_ORDERS_DB_USER: 'orders',
    INTERNAL_ORDERS_DB_PASSWORD: ordersPassword,
    INTERNAL_ORDERS_POOL_LIMIT: '4',
    INTERNAL_PUSH_ENABLED: 'true',
    INTERNAL_PUSH_DB_USER: 'push',
    INTERNAL_PUSH_DB_PASSWORD: pushPassword,
    INTERNAL_PUSH_POOL_LIMIT: '4',
    ...env,
    INTERNAL_WRITE_ENABLED: 'true',
    INTERNAL_WRITE_POOL_LIMIT: '3',
    INTERNAL_WRITE_DB_USER: 'writer',
    INTERNAL_WRITE_DB_PASSWORD: writerPassword,
    INTERNAL_CLIENTS: JSON.stringify([account, webAccount, ...s2, ...s3, ...s4, ...s5, ...s6, legacy.account])
  };
  const check = async () => {
    const res = await fetch(api + '/health/db', {
      headers: { authorization: 'Bearer ' + credentials.HEALTH_TOKEN },
      signal: AbortSignal.timeout(5000)
    });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ok: true });
    const menu = await fetch(web + '/api/menu', { signal: AbortSignal.timeout(12000) });
    assert.equal(menu.status, 200);
    assert.equal((await menu.json()).items.length, 7);
  };
  report.phase = 'inverse-auth';
  for (const client of [account, ...s2, ...s3, ...s4, ...s5, ...s6, legacy.account])
    for (const path of ['/health/db', '/v1/menu/query']) {
      const menu = path === '/v1/menu/query';
      const response = await fetch(api + path, {
        method: menu ? 'POST' : 'GET',
        headers: {
          authorization: 'Bearer ' + client.token,
          'content-type': 'application/json',
          connection: 'close'
        },
        body: menu ? JSON.stringify({ imageIds: [1] }) : undefined,
        signal: AbortSignal.timeout(5000)
      });
      assert.equal(response.status, 401);
      await response.arrayBuffer();
    }
  report.phase = 'startup-isolation';
  await expectStartupFailure({});
  await expectStartupFailure({ ...env, INTERNAL_PORT: new URL(api).port });
  await check();
  let verifyRestart;
  for (let iteration = 0; iteration < 2; iteration++) {
    const cleanup = new AsyncDisposableStack();
    try {
      report.phase = 's1-start';
      const compare = iteration === 0 ? await reference(temp, env, webAccount, cleanup, report) : null;
      const url = await start(
        '.',
        process.execPath,
        ['src/internal/main.js'],
        candidate,
        cleanup,
        'INTERNAL_PORT'
      );
      if (iteration === 0) {
        await compare(url, 'before');
        await checkReads(url, webAccount, check, report);
        await exercisePush(url, s3, db, report, check, s2);
        verifyRestart = await exercise(url, s2, db, report, check);
        await compare(url, 'after');
        await exerciseOrders(url, s4, db, report, check, s3);
        await compare(url, 'orders');
        const edit = signed(
          versionClient,
          reads.find((r) => r.id === 'W015'),
          {}
        );
        const order = await fetch(url + edit.url, edit.init);
        assert.equal(order.status, 200);
        assert.equal((await order.json()).data.version, 0);
        await exerciseFinance(url, s5, db, report, check, s4);
        await compare(url, 'finance');
        await exerciseMarketing(url, s6, db, report, check);
        await compare(url, 'marketing');
        await exerciseLegacy(url, db, port, legacy, s3, report, check);
        await compare(url, 'legacy');
        await db.query('DELETE FROM internal_fixture.dandorak_item WHERE id=91');
        const price = signed(
          webAccount,
          reads.find((r) => r.id === 'W130'),
          {}
        );
        const unavailable = await fetch(url + price.url, price.init);
        assert.equal(unavailable.status, 503);
        await unavailable.json();
        await check();
        report.phase = 'isolation';
      }
      if (iteration === 1) await verifyRestart(url);
      async function read(subject, credential) {
        const stamp = String(Date.now()),
          nonce = token();
        const message = ['tenapi-internal', 'web', 'tenant', subject, 'GET', path, stamp, nonce].join('\n');
        const signature = createHmac('sha256', Buffer.from(account.signingKey, 'hex'))
          .update(message)
          .digest('hex');
        return fetch(url + path, {
          headers: {
            authorization: 'Bearer ' + credential,
            'x-service': 'web',
            'x-tenant': 'tenant',
            'x-subject': subject,
            'x-timestamp': stamp,
            'x-nonce': nonce,
            'x-signature': signature
          },
          signal: AbortSignal.timeout(5000)
        });
      }
      for (const value of Object.values(credentials)) assert.equal((await read('owner', value)).status, 401);
      assert.equal((await read('other', account.token)).status, 404);
      const result = await read('owner', account.token);
      assert.equal(result.status, 200);
      assert.deepEqual(await result.json(), { data: { status: 'COMMITTED' } });
      await check();
    } finally {
      await cleanup.disposeAsync();
    }
    await check();
    const [rows] = await db.query(
      "SELECT COUNT(*) AS total FROM information_schema.processlist WHERE user in ('observer','writer','push','orders','finance','marketing','legacy_sms')"
    );
    assert.equal(rows[0].total, 0);
  }
}
