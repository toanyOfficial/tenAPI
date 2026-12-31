import test from 'node:test';
import assert from 'node:assert/strict';
import { createInternal } from '../../src/internal/operations.js';
import { pushRoutes } from '../../src/internal/push/routes.js';
import { validate } from '../../src/internal/push/index.js';
import { pushAccounts } from '../../verification/s3/mysql.js';
import { token } from '../../verification/sandbox.js';
import {
  paymentRequestNeedsWork,
  isTimedRequestDue,
  resolvePenaltyPolicy,
  runScheduledPushJobs,
  targets
} from '../../src/internal/push/schedule.js';

test('S3 isolates worker, SMS, subscriber, event and S2 scopes', () => {
  const clients = pushAccounts(token);
  assert.equal(pushRoutes.length, 9);
  assert.equal(Object.keys(targets).length, 15);
  assert.doesNotThrow(() => createInternal(clients));
  for (const scope of ['W064:write', 'W066:write', 'W037:write', 'W068:read', 'subscription:admin']) {
    const c = clients[1];
    assert.throws(() => createInternal([{ ...c, scopes: [...c.scopes, scope] }]));
  }
});
test('S3 rejects target, clock, admin and worker overrides', () => {
  for (const [id, x] of [
    [60, { orderId: 0 }],
    [61, { limit: 26 }],
    [61, { limit: 1, worker: 'fake' }],
    [62, { minutes: 1 }],
    [63, { attempt: 1, results: [{ id: 1, status: 'SENT' }] }],
    [64, { event: 'ORDER_CREATED', referenceId: 1, targetKey: 'x' }],
    [64, { event: 'PAYMENT_COMPLETED', referenceId: 1, completion: 'x' }],
    [65, { deviceFingerprint: 'id', fcmToken: 'sensitive' }],
    [66, { deviceFingerprint: 'id', fcmToken: 'a', userType: 'ADMIN' }],
    [67, { now: 'tomorrow' }],
    [68, { deliveryDate: '2026-02-29', testMode: false }]
  ])
    assert.throws(() => validate('W0' + id, x, { subject: '1234', scopes: [] }));
});
test('Seoul office payment rules and penalty boundaries', () => {
  const now = new Date('2026-10-31T15:00:00Z');
  assert.equal(isTimedRequestDue('2026-11-01 00:10:00', now), true);
  assert.equal(isTimedRequestDue('2026-11-01 00:10:01', now), false);
  assert.equal(isTimedRequestDue('2026-11-01 00:00:00', new Date(+now - 1000)), false);
  assert.equal(paymentRequestNeedsWork({ paymentMethod: 'CARD_ONSITE' }), false);
  assert.equal(
    paymentRequestNeedsWork({
      paymentMethod: 'CARD_ONSITE',
      receiptType: 'TAX_INVOICE',
      completedYn: 1,
      taxCompletedYn: 0
    }),
    true
  );
  assert.equal(resolvePenaltyPolicy(1000000, '2026-11-01', now).stage, 'PENALTY_100');
  assert.equal(resolvePenaltyPolicy(10000001, '2026-11-01', now), null);
});
test('all five scheduled tasks and legacy dedup keys at KST cutoffs', async () => {
  const order = { id: 1, phone: 'test', orderDate: '2026-11-02', totalAmount: 10000 };
  for (const [time, count] of [
    ['11:29', 1],
    ['11:30', 2],
    ['14:00', 3],
    ['15:00', 5]
  ]) {
    const jobs = [];
    const repo = {
      reset() {},
      stats: () => ({}),
      imminentPaymentRequests: () => [],
      paymentRequests: () => [{ paymentMethod: 'CARD_ONLINE', orderId: 1 }],
      pendingDepositCount: () => 1,
      tomorrowOrders: () => [order],
      penaltyOrders: () => [order],
      enqueue: (job) => {
        jobs.push(job);
        return { created: true };
      }
    };
    const result = await runScheduledPushJobs(repo, new Date('2026-11-01T' + time + ':00+09:00'));
    assert.equal(result.length, count);
    if (count === 5)
      assert.deepEqual(
        jobs.map((x) => x.dedupKey),
        [
          'PAYMENT_REQUEST_DAILY:20261101',
          'DEPOSIT_PENDING:20261101',
          'TOMORROW_ORDER_REMINDER:1:20261101',
          'PENALTY_NOTICE:1:20:20261101060000'
        ]
      );
  }
});

test('S3 paths match the plan, both public credentials fail before SQL', async () => {
  const { readFileSync } = await import('node:fs');
  const { request } = await import('../../verification/s2/client.js');
  const plan = readFileSync('docs/dandorak_web-api-gap-analysis.md', 'utf8');
  const clients = pushAccounts(token);
  let calls = 0;
  const server = createInternal(clients, null, null, null, () => {
    calls++;
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    const publicTokens = [token(), token()];
    for (const r of pushRoutes) {
      assert.ok(
        plan
          .replaceAll(String.fromCharCode(96), '')
          .includes('|' + r.id + '|S3 ' + r.role + '|' + r.method + ' ' + r.template + '|')
      );
      const client = clients.find((c) => c.scopes.includes(r.scope));
      for (const secret of publicTokens) {
        const { url, init } = request(client, Number(r.id.slice(1)));
        init.headers.authorization = 'Bearer ' + secret;
        const res = await fetch('http://127.0.0.1:' + server.address().port + url, init);
        assert.equal(res.status, 401);
        await res.arrayBuffer();
      }
    }
    assert.equal(calls, 0);
  } finally {
    server.close();
  }
});
