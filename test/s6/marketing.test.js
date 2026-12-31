import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createInternal } from '../../src/internal/operations.js';
import { marketingRoutes } from '../../src/internal/marketing/routes.js';
import { validate } from '../../src/internal/marketing/input.js';
import { normalizePlaceReport, normalizeSmartcallReport } from '../../src/internal/marketing/parse.js';
import { marketingAccounts } from '../../verification/s6/mysql.js';
import { token } from '../../verification/sandbox.js';
import { request } from '../../verification/s2/client.js';
import { checkSchema } from '../../src/internal/marketing/index.js';
test('S6 routes match DEC-009 and require dedicated credentials and signed scope', async () => {
  const spec = readFileSync('docs/dandorak_web-api-gap-analysis.md', 'utf8').replaceAll('`', '');
  assert.deepEqual(
    marketingRoutes.map((r) => r.id),
    ['W117', 'W118', 'W119', 'W120', 'W121', 'W122', 'W123']
  );
  const clients = marketingAccounts(token);
  assert.throws(() => createInternal([{ ...clients[0], placeIds: [] }]));
  assert.throws(() => createInternal([{ ...clients[0], scopes: ['W117:read', 'W001:read'] }]));
  let hits = 0;
  const server = createInternal(clients, null, null, null, null, null, null, () => {
    hits++;
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    const unrelated = [token(), token()];
    for (const [i, r] of marketingRoutes.entries()) {
      assert.ok(spec.includes('|' + r.id + '|S6 marketing|' + r.method + ' ' + r.template + '|'));
      for (const secret of [...unrelated, null]) {
        const { url, init } = request(secret ? clients[i] : clients[(i + 1) % 7], 117 + i);
        if (secret) init.headers.authorization = 'Bearer ' + secret;
        const res = await fetch('http://127.0.0.1:' + server.address().port + url, init);
        assert.equal(res.status, secret ? 401 : 403);
        await res.arrayBuffer();
      }
    }
    assert.equal(hits, 0);
  } finally {
    server.close();
  }
});
test('S6 rejects unbound businesses, invalid dates, parser overrides and mixed targets', () => {
  const a = { placeIds: ['123'] };
  for (const [n, x] of [
    [118, { placeSeq: 456 }],
    [120, { placeId: 123, parserVersion: 2 }],
    [121, { placeId: 123, receivedDate: '2026-02-29' }],
    [121, { placeId: 123, from: '2020-01-01', to: '2026-01-01' }],
    [122, { placeId: 123, month: '2026-13' }],
    [
      123,
      {
        placeId: 123,
        startDate: '2026-01-01',
        endDate: '2026-01-31',
        periodType: 'custom',
        target: 'review',
        normalizedRows: [{ source: 'place' }]
      }
    ]
  ])
    assert.throws(() => validate(n, x, 123, a));
  assert.equal(validate(117, {}, 0, a).placeId, '123');
});
test('S6 schema preflight uses no DDL and fails closed on missing keys', async () => {
  const statements = [];
  await assert.rejects(
    checkSchema({
      query: async (s) => {
        statements.push(s);
        return [[]];
      }
    })
  );
  assert.ok(statements.length && statements.every((s) => s.startsWith('SELECT')));
});
test('web call and inflow normalization preserve zeros, ranking and Korean dimensions', () => {
  const rows = normalizeSmartcallReport({
    all: { data: [{ date: '20260101', attempt: 0, average: 1.5, missed: null }] }
  });
  assert.deepEqual(
    rows.map((r) => [r.metricCode, r.metricValue]),
    [
      ['call.attempt', 0],
      ['call.average_seconds', 1.5]
    ]
  );
  const [item] = normalizePlaceReport({ target: 'place_inflow_channel', metrics: 'pv' }, [
    { date_time: '2026-01-01', mapped_channel_name: '검색', pv: '1,231', rank: 2 }
  ]);
  assert.deepEqual([item.dimensionValue, item.metricValue, item.ranking], ['검색', 1231, 2]);
});
