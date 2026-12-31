import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createInternal, routes } from '../../src/internal/operations.js';
import { legacyAudience, legacyHandler } from '../../src/internal/push/legacy.js';
import { pushRoutes } from '../../src/internal/push/routes.js';
import { marketingRoutes } from '../../src/internal/marketing/routes.js';
import { financeRoutes } from '../../src/internal/finance/routes.js';
import { orderRoutes } from '../../src/internal/orders/routes.js';
import { resources } from '../../src/internal/resources/routes.js';
import { reads } from '../../src/internal/routes.js';
import { token } from '../../verification/sandbox.js';
import { request } from '../../verification/s2/client.js';

test('all 130 W contracts and 236 DB classifications, including 12 non-HTTP operations', () => {
  const doc = readFileSync('docs/dandorak_web-api-gap-analysis.md', 'utf8').replaceAll('`', '').split('\n');
  const all = [
    ...routes,
    ...reads,
    ...resources,
    ...pushRoutes,
    ...orderRoutes,
    ...financeRoutes,
    ...marketingRoutes,
    legacyAudience
  ];
  const ids = new Set(all.map((r) => r.id));
  const contracts = doc.filter((l) => /^\|W\d{3}\|/.test(l));
  assert.equal(contracts.length, 130);
  assert.equal(all.length, 130);
  assert.equal(ids.size, 130);
  for (const r of all) {
    const contract = contracts.find((l) => l.startsWith('|' + r.id + '|'));
    assert.equal(contract.split('|')[3], r.method + ' ' + (r.template ?? '/v1/operations/{key}'));
  }
  const rows = doc.filter((l) => l.startsWith('|[DB'));
  assert.equal(rows.length, 236);
  assert.deepEqual(
    rows.map((l) => Number(l.slice(4, 7))).sort((a, b) => a - b),
    Array.from({ length: 236 }, (_, i) => i + 1)
  );
  assert.deepEqual(
    rows.filter((l) => l.includes('|X 운영 분리|')).map((l) => Number(l.slice(4, 7))),
    [35, 73, 195, 213, 214, 215, 216, 217, 218, 219, 220, 221]
  );
  for (const row of rows) {
    const refs = row.match(/W\d{3}/g) ?? [];
    assert.equal(refs.length === 0, row.includes('|X 운영 분리|'));
    assert.ok(refs.every((ref) => ids.has(ref)));
  }
});
test('legacy route is opt-in, has independent credentials and rejects unsafe parameters before SQL', async () => {
  const account = {
    service: 'legacy',
    tenant: 'tenant',
    scopes: ['W124:read'],
    token: token(),
    signingKey: token()
  };
  let hits = 0;
  const handler = legacyHandler({
    getConnection() {
      hits++;
      throw Error();
    }
  });
  const serverFor = (clients, h) => createInternal(clients, null, null, null, null, null, null, null, h);
  assert.throws(() => serverFor([account]));
  assert.throws(() => serverFor([{ ...account, scopes: ['W124:read', 'W068:read'] }], handler));
  for (const enabled of [false, true]) {
    const server = enabled
      ? serverFor([account], handler)
      : serverFor([{ ...account, scopes: ['W068:read'] }]);
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    try {
      const valid = { storedDate: '2026-11-01', testMode: false };
      for (const [input, status] of [
        [valid, 401],
        [{ ...valid, storedDate: '2026-02-29' }, 400],
        [{ ...valid, phone: 'test' }, 400],
        [{ ...valid, testMode: 1 }, 400],
        [{ deliveryDate: valid.storedDate, testMode: false }, 400]
      ]) {
        const { url, init } = request(account, 124, input);
        if (status === 401) init.headers.authorization = 'Bearer ' + token();
        const res = await fetch('http://127.0.0.1:' + server.address().port + url, init);
        assert.equal(res.status, enabled ? status : 404);
        await res.arrayBuffer();
      }
    } finally {
      server.close();
    }
  }
  assert.equal(hits, 0);
});

import { baselineCoverage } from '../../verification/s7/residual.js';
test('V10 rejects missing DB IDs, duplicate cases and broken fingerprints', () => {
  const catalog = Array.from({ length: 222 }, (_, i) => ({ key: 'DB' + String(i + 1).padStart(3, '0') }));
  const baseline = Array.from({ length: 241 }, (_, i) => ({
    id: (i % 222) + 1,
    label: String(i),
    ids: [(i % 222) + 1],
    fingerprint: 'a'.repeat(64)
  }));
  baselineCoverage(catalog, baseline);
  assert.throws(() => baselineCoverage(catalog.slice(1), baseline));
  assert.throws(() => baselineCoverage(catalog, [baseline[1], ...baseline.slice(1)]));
  assert.throws(() =>
    baselineCoverage(
      catalog,
      baseline.map((r) => ({ ...r, ids: [1] }))
    )
  );
  assert.throws(() =>
    baselineCoverage(
      catalog,
      baseline.map((r) => ({ ...r, fingerprint: 'broken' }))
    )
  );
});
