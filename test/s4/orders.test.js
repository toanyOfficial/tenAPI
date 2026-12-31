import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createInternal } from '../../src/internal/operations.js';
import { orderRoutes } from '../../src/internal/orders/routes.js';
import { orderAccounts } from '../../verification/s4/mysql.js';
import { request } from '../../verification/s2/client.js';
import { token } from '../../verification/sandbox.js';
import { validate } from '../../src/internal/orders/input.js';
import {
  getOrderTimeBucket,
  automaticOrderAvailabilityStatus
} from '../../src/internal/orders/order-availability-sync.js';
import { orderLineUnitPrice, orderLineAmount } from '../../src/internal/orders/order-line-pricing.js';
import { deliverNext } from '../../src/internal/orders/outbox.js';
import { calculateRegularOrderTransport } from '../../src/internal/orders/regular-order-validation.js';

test('S4 isolates every approved path from menu, health and other writers before SQL', async () => {
  const spec = readFileSync('docs/dandorak_web-api-gap-analysis.md', 'utf8').replaceAll('`', '');
  assert.equal(new Set(orderRoutes.map((r) => r.id)).size, 22);
  const clients = orderAccounts(token);
  const writer = clients.find((c) => c.service === 'ordersW087');
  for (const scope of ['W126:write', 'W064:write', 'W053:write', 'checkout:admin', 'payment:sensitive']) {
    assert.throws(() => createInternal([{ ...writer, scopes: [...writer.scopes, scope] }]));
  }
  let hits = 0;
  const server = createInternal(clients, null, null, null, null, () => {
    hits++;
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    const secrets = [token(), token()];
    for (const route of orderRoutes) {
      assert.ok(
        spec.includes('|' + route.id + '|S4 ' + route.role + '|' + route.method + ' ' + route.template + '|')
      );
      for (const secret of secrets) {
        const client = clients.find((a) => a.scopes.includes(route.scope));
        const { url, init } = request(client, Number(route.id.slice(1)));
        init.headers.authorization = 'Bearer ' + secret;
        const response = await fetch('http://127.0.0.1:' + server.address().port + url, init);
        assert.equal(response.status, 401);
        await response.arrayBuffer();
      }
    }
    assert.equal(hits, 0);
  } finally {
    server.close();
  }
});
test('Payment filters, owner and version checks reject ambiguous and unsafe requests', () => {
  for (const [n, x] of [
    [69, { date: '2026-02-30', time: '12:00', province: 'a', district: 'b' }],
    [70, { remarks: '', detailedAddress: '' }],
    [72, { latitude: 91, longitude: 0 }],
    [73, {}],
    [75, { officePaymentYn: '1' }],
    [77, { version: 1, cancelled: true }],
    [78, { total: 1 }],
    [79, {}],
    [80, { clientId: 1 }],
    [82, { discount_amount: -1 }],
    [83, { monthly: 'true' }],
    [83, { orderId: '1', startDate: '2026-06-01' }],
    [
      85,
      { payment: { paymentMethod: 'CARD_ONLINE', receiptType: 'NONE', cardNumberEncrypted: 'plaintext' } }
    ],
    [86, { orderId: 0 }],
    [87, { completed: 1 }],
    [88, {}],
    [126, { date: '2026-01-01' }],
    [128, { id: 2 }]
  ])
    assert.throws(() => validate(n, x, { scopes: [] }));
  const f = validate(83, { startDate: '2026-11-01', endDate: '2026-11-30' });
  assert.equal(f.dateField, 'order');
  assert.equal(f.includeMonthlyTax && f.includeMonthlyPayment, true);
  assert.deepEqual(f.completed, [0, 1]);
});
test('KST slot boundaries and automatic congestion thresholds', () => {
  assert.deepEqual(['09:59', '10:00', '14:59', '15:00', '18:59', '19:00'].map(getOrderTimeBucket), [
    null,
    'lunch',
    'lunch',
    'afternoon',
    'afternoon',
    null
  ]);
  assert.deepEqual([9, 10, 14, 15].map(automaticOrderAvailabilityStatus), [
    'smooth',
    'busy',
    'busy',
    'closed'
  ]);
});
test('Stored order prices, contract pickup quantities and amount limits', () => {
  assert.equal(orderLineUnitPrice(3000, 2000), 2000);
  assert.equal(orderLineUnitPrice(3000, undefined), 3000);
  assert.throws(() => orderLineUnitPrice(3000, null));
  assert.throws(() => orderLineAmount(32767, 8388607));
  assert.equal(
    calculateRegularOrderTransport({ deliveryQty: 2, pickupQty: 3, pickupRequested: true, unitPrice: 100 })
      .totalQty,
    5
  );
});
test('An uncertain W064 response keeps the event and uses the same delivery key', async () => {
  const keys = [];
  let processed = false;
  const orders = {
    query: async () => [[{ id: 42, event_type: 'ORDER_CREATED', reference_id: 1, attributes: {} }]],
    execute: async () => {
      processed = true;
    }
  };
  const enqueue = async (r, a, path, x, key) => {
    assert.equal(r.id, 'W064');
    assert.equal(x.referenceId, 1);
    keys.push(key);
    return keys.length === 1
      ? { status: 202 }
      : { status: 200, data: [{ created: false, reason: 'DUPLICATE' }] };
  };
  await assert.rejects(deliverNext(orders, enqueue, 'tenant'));
  assert.equal(processed, false);
  await deliverNext(orders, enqueue, 'tenant');
  assert.equal(processed, true);
  assert.equal(keys[0], keys[1]);
});
