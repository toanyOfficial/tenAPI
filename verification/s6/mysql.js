import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { marketingRoutes } from '../../src/internal/marketing/routes.js';
import { request } from '../s2/client.js';

export function marketingAccounts(token) {
  return marketingRoutes.map((r) => ({
    service: 'marketing' + r.id,
    tenant: 'tenant',
    placeIds: ['701', '702', '703'],
    token: token(),
    signingKey: token(),
    scopes: r.write ? [r.scope, 'operation:read'] : [r.scope]
  }));
}
export async function seedMarketing(db, password) {
  for (const sql of readFileSync(new URL('./schema.sql', import.meta.url), 'utf8').split(/;\s*\n/))
    if (sql.trim()) await db.query(sql);
  await db.query('ALTER TABLE sp_metric_value ADD CONSTRAINT bad_fixture CHECK(metric_value<>-999)');
  await db.query("CREATE USER 'marketing'@'%' IDENTIFIED BY ?", [password]);
  for (const t of [
    'sp_business',
    'sp_period',
    'sp_metric',
    'sp_metric_value',
    'sp_extension_raw_import',
    'sp_api_collection',
    'tenapi_operation_receipts'
  ]) {
    const grant =
      t === 'sp_metric'
        ? 'SELECT,INSERT,UPDATE,DELETE'
        : t === 'sp_api_collection'
          ? 'SELECT,INSERT'
          : 'SELECT,INSERT,UPDATE';
    await db.query('GRANT ' + grant + ' ON internal_fixture.' + t + " TO 'marketing'@'%'");
  }
}
export async function exerciseMarketing(url, accounts, db, report, check) {
  const seen = new Set();
  const sql = async (s, args) => (await db.query(s, args))[0];
  async function call(n, x, id = 1, status = 200, key) {
    report.phase = 'marketing:W' + n;
    const r = request(accounts[n - 117], n, x, id, key);
    const res = await fetch(url + r.url, r.init),
      body = await res.json();
    assert.equal(res.status, status, 'W' + n + ' ' + (body.error?.code ?? 'status'));
    if (status === 200) seen.add(n);
    return body.data;
  }
  const placeId = '702',
    month = '2026-11',
    startDate = month + '-01',
    endDate = month + '-30';
  await call(117, { placeId: '704' }, 1, 403);
  const first = await call(118, { bookingBusinessId: '501' }, 701);
  assert.equal((await call(118, { placeSeq: 701, smartcallId: '601' }, 702)).id, first.id);
  assert.equal(await call(117, { placeId: 701 }), null);
  assert.equal((await call(117, { placeId })).bookingBusinessId, '501');
  await call(118, { bookingBusinessId: '501' }, 703, 409);
  assert.equal(await call(117, { placeId: 703 }), null);
  const raw = {
    placeId,
    source: 'chrome_extension',
    captureId: 'synthetic-01',
    capturedAt: startDate + 'T01:00:00Z',
    bookingBusinessId: '501',
    targetType: 'place',
    extensionVersion: '1.0',
    request: {
      method: 'GET',
      url: 'https://example.invalid/x?dimensions=date_time&token=discard',
      headers: { cookie: 'discard' }
    },
    dateRange: { startDate, endDate },
    response: {
      status: 200,
      body: { rows: [{ date_time: startDate, pv: 0 }], nested: { accessToken: 'discard' } }
    }
  };
  const key = randomUUID();
  const receipt = await call(119, raw, 1, 200, key);
  assert.deepEqual(await call(119, raw, 1, 200, key), receipt);
  assert.equal((await call(119, raw)).duplicated, true);
  await call(119, { ...raw, extensionVersion: '2' }, 1, 409);
  await call(119, { ...raw, captureId: 'new' }, 1, 409, key);
  const stored = await sql('SELECT request_url,response_body_json FROM sp_extension_raw_import');
  assert.equal(stored.length, 1);
  assert.ok(!JSON.stringify(stored).includes('discard'));
  const parsing = { placeId, parserVersion: 1 };
  const concurrent = await Promise.all([1, 2].map(() => call(120, parsing, receipt.id)));
  assert.equal(concurrent.filter((r) => r.duplicated).length, 1);
  const [item] = await call(121, { placeId, parseStatus: 'parsed' });
  assert.equal(item.id, receipt.id);
  assert.ok(!('responseBody' in item));
  const bad = await call(119, {
    ...raw,
    captureId: 'invalid',
    response: { status: 200, body: { rows: [{ unknown: 1 }] } }
  });
  assert.equal((await call(120, parsing, bad.id)).parseStatus, 'parse_failed');
  const phone = await call(119, {
    ...raw,
    captureId: 'calls',
    targetType: 'smartcall',
    response: { status: 200, body: { all: { data: [{ date: startDate, success: 0 }] } } }
  });
  assert.equal((await call(120, parsing, phone.id)).saveSummary.metricCount, 1);
  const point = {
    source: 'smartcall',
    category: 'call',
    reportKey: 'smartcall-extension',
    metricCode: 'call.attempt',
    metricName: 'calls',
    unit: 'count',
    metricDate: startDate,
    valueScope: 'daily',
    metricValue: 4
  };
  const target = {
    placeId,
    startDate,
    endDate,
    periodType: 'custom',
    target: 'smartcall',
    normalizedRows: [point],
    apiCollection: {
      endpoint: 'https://example.invalid/x',
      requestMethod: 'GET',
      requestHeaders: { token: 'discard' },
      httpStatus: 200,
      parseStatus: 'success',
      reportKey: 'smartcall-extension',
      responseBody: { cookie: 'discard' }
    }
  };
  await call(
    123,
    { ...target, normalizedRows: [point, { ...point, metricDate: month + '-02', metricValue: -999 }] },
    1,
    422
  );
  assert.equal((await sql('SELECT id FROM sp_api_collection')).length, 2);
  assert.equal((await sql('SELECT id FROM sp_metric_value')).length, 2);
  const saved = await call(123, target);
  assert.equal(saved.insertedCount, 1);
  assert.equal((await call(123, target)).unchangedCount, 1);
  assert.ok(
    !JSON.stringify(await sql('SELECT request_headers,response_body FROM sp_api_collection')).includes(
      'discard'
    )
  );
  await sql(
    "INSERT INTO sp_metric(source,category,metric_code,metric_name) VALUES ('place','inflow','data.bookingStatistics.total','legacy')"
  );
  await sql(
    "INSERT INTO sp_metric_value(period_id,metric_id,value_scope,metric_value) VALUES (?,LAST_INSERT_ID(),'period_total',7)",
    [saved.periodId]
  );
  assert.equal(
    (await call(123, { ...target, normalizedRows: [{ ...point, metricValue: 6 }] })).updatedCount,
    1
  );
  assert.equal(
    (await call(122, { placeId, month, metricCode: 'data.bookingStatistics.total' }))[0].source,
    'booking'
  );
  await call(123, { ...target, placeId: 703, normalizedRows: [{ ...point, metricValue: 99 }] });
  await call(120, { placeId: 703, parserVersion: 1 }, receipt.id, 404);
  const { sections } = await call(122, { placeId, month });
  assert.equal(sections.totalInflow.values[startDate], 0);
  assert.equal(sections.totalInflow.values[month + '-02'], null);
  assert.equal(sections.smartcall.find((s) => s.metricCode === 'call.attempt').total, 6);
  assert.equal(seen.size, 7);
  report.s6 = { routes: seen.size, externalCalls: 0 };
  await check();
}
