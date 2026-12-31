import { test } from 'node:test';
import assert from 'node:assert/strict';
import { financeRoutes, checkFinanceScopes } from '../../src/internal/finance/routes.js';
import { validate } from '../../src/internal/finance/input.js';
import { isAmountBalanced } from '../../src/internal/finance/payment-management-core-service.js';
import { calculateCurrentBalance } from '../../src/internal/finance/ledger-management-query-service.js';
test('S5 covers W089–116 and W129 exactly once', () => {
  assert.deepEqual(
    financeRoutes.map((r) => Number(r.id.slice(1))),
    [...Array.from({ length: 28 }, (_, i) => i + 89), 129]
  );
  assert.equal(new Set(financeRoutes.map((r) => r.method + r.template)).size, 29);
  for (const r of financeRoutes) {
    checkFinanceScopes([r.scope]);
    assert.throws(() => checkFinanceScopes([r.scope, 'W001:read']));
  }
  for (const scopes of [
    ['transfer:all'],
    ['W108:write', 'W104:write'],
    ['W115:read', 'W129:read'],
    ['W097:write', 'balance:force']
  ])
    assert.throws(() => checkFinanceScopes(scopes));
});
test('invalid references, dates, export intent and amount boundaries', () => {
  for (const [n, x] of [
    [104, { ids: [] }],
    [104, { ids: [1], allPending: true }],
    [104, { allPending: true }],
    [108, { recipientId: 1, amount: -1 }],
    [
      100,
      {
        step: 'manual',
        left: [{ sourceType: 'quote', sourceId: 1 }],
        right: [{ sourceType: 'quote', sourceId: 1 }]
      }
    ],
    [93, { from: '2026-02-29' }],
    [129, { orderIds: Array(501).fill(1) }],
    [129, { orderIds: [1.1] }]
  ])
    assert.throws(() => validate(n, x, { scopes: [] }));
  assert.deepEqual(validate(129, { orderIds: [2, 1, 2] }).orderIds, [2, 1]);
  for (const delta of [0, 10, -10, 11, -11, 500, -500, 501, -501])
    assert.equal(isAmountBalanced(1000 + delta, 1000), Math.abs(delta) <= 10);
  assert.equal(
    calculateCurrentBalance({
      previousBalance: '9007199254740993',
      paymentAmount: '1',
      orderAmount: '3',
      adjustmentAmount: '2'
    }),
    '9007199254740993'
  );
});

import { readFileSync } from 'node:fs';
import { createInternal } from '../../src/internal/operations.js';
import { financeAccounts } from '../../verification/s5/mysql.js';
import { token } from '../../verification/sandbox.js';
import { request } from '../../verification/s2/client.js';
test('all S5 contracts match the design and reject unrelated credentials before SQL', async () => {
  const spec = readFileSync('docs/dandorak_web-api-gap-analysis.md', 'utf8').replaceAll('`', '');
  const accounts = financeAccounts(token);
  let hits = 0;
  const server = createInternal(accounts, null, null, null, null, null, () => {
    hits++;
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    const unrelated = [token(), token()];
    for (const route of financeRoutes) {
      assert.ok(
        spec.includes('|' + route.id + '|S5 ' + route.role + '|' + route.method + ' ' + route.template + '|')
      );
      for (const secret of unrelated) {
        const account = accounts.find((a) => a.scopes.includes(route.scope));
        const { url, init } = request(account, Number(route.id.slice(1)));
        init.headers.authorization = 'Bearer ' + secret;
        const res = await fetch('http://127.0.0.1:' + server.address().port + url, init);
        assert.equal(res.status, 401);
        await res.arrayBuffer();
      }
    }
    assert.equal(hits, 0);
  } finally {
    server.close();
  }
});
