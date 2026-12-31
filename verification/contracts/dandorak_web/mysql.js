import assert from 'node:assert/strict';
import { reads } from '../../../src/internal/routes.js';
import { inputs, signed } from './cases.js';

export async function checkReads(base, account, official, report) {
  async function call(id, input, status = 200, owner) {
    report.phase = 'web:' + id;
    const route = reads.find((r) => r.id === id);
    const { url, init } = signed(account, route, input, owner);
    const res = await fetch(base + url, init);
    assert.equal(res.status, status, id);
    const body = await res.json();
    if (status === 200) assert.ok(Object.hasOwn(body, 'data'));
    return body.data;
  }
  const results = {};
  for (const route of reads) results[route.id] = await call(route.id);
  assert.equal(Object.keys(results).length, 37);
  assert.equal(results.W012.orders.length, 1);
  assert.equal(results.W127.length, 1);
  assert.deepEqual(results.W006.selectableItemIds, [1, 2]);
  assert.deepEqual(results.W006.current.find((i) => i.id === 1).aliases, ['별칭']);
  assert.equal((await call('W127', inputs[127], 200, '01000000001')).length, 6);
  assert.equal((await call('W014', inputs[14], 200, '01000000001')).length, 5);
  assert.equal(results.W029.categoryItems.length, 2);
  assert.equal(results.W130.service_charge_policy, 'REGISTERED_LEGACY_119');
  assert.deepEqual(
    results.W031.find((i) => i.menuName === '운송비'),
    { menuName: '운송비', quantity: 1, amount: 1200 }
  );
  for (const axis of ['day', 'dayType', 'dayItem', 'dayCategory', 'monthItem', 'monthCategory']) {
    const [rows] = await Promise.all([call('W023', { ...inputs[23], axis }), official()]);
    assert.equal(
      rows.reduce((sum, r) => sum + Number(r.saleAmt), 0),
      7200
    );
    assert.equal(
      rows.reduce((sum, r) => sum + Number(r.qty), 0),
      6
    );
  }
  assert.deepEqual(await call('W023', { ...inputs[23], itemTypes: '' }), []);
  assert.equal((await call('W031', { ...inputs[31], axis: 'settlement' }))[0].lineAmount, 7200);
  await call('W031', { ...inputs[31], clientId: 2 }, 404);
  await call('W031', inputs[31], 404, '01000000001');
  await call('W013', { phone: '01000000001' }, 403);
  assert.equal((await call('W012', { mode: 'history' })).total, 1);
  assert.equal((await call('W012', { mode: 'latest' })).orders.length, 1);
  assert.deepEqual((await call('W130', {})).service_prices, { delivery: 500, pickup: 200 });
  const hundred = { ...inputs[130], items: Array(100).fill({ itemId: 1, quantity: 1 }) };
  await call('W130', hundred);
  await call('W130', { ...hundred, items: [...hundred.items, hundred.items[0]] }, 400);
  assert.equal(
    (await call('W130', { ...inputs[130], fulfillmentMethod: 'STORE_PICKUP', pickupRequired: false })).charges
      .total,
    0
  );
  const charges = await call('W130', inputs[130], 200, '01000000001');
  assert.equal(charges.charges.total, 1000);
  report.webRoutes = Object.keys(results).length;
  // V26 — KST midnight, duplicate/missing positions, zero and fallback prices.
  const period = { startDate: '2026-01-31', endDate: '2026-02-01' };
  const summary = await call('W023', { ...period, axis: 'day' });
  assert.deepEqual(
    summary.map((r) => [r.saleDate, Number(r.qty), Number(r.saleAmt)]),
    [
      ['2026-01-31', 5, 19000],
      ['2026-02-01', 2, 9000]
    ]
  );
  const groups = await call('W023', { ...period, axis: 'dayCategory' });
  assert.deepEqual(
    groups.map((r) => [Number(r.categoryId), Number(r.saleAmt)]),
    [
      [0, 15000],
      [1, 4000],
      [1, 9000]
    ]
  );
  const other = await call('W023', { ...period, axis: 'dayItem', itemTypes: 'OTHER' });
  assert.deepEqual(
    other.map((r) => r.name),
    ['missing']
  );
  const monthly = await call('W023', {
    ...period,
    startDate: '2026-01-01',
    endDate: '2026-01-01',
    axis: 'monthItem'
  });
  assert.deepEqual(monthly.map((r) => [r.name, Number(r.saleAmt)]).sort(), [
    ['missing', 15000],
    ['new', 4000],
    ['old', 0]
  ]);
  // V27 — distinct transport orders, actual amounts, ordinary units.
  const march = { startMonth: '2026-03', endMonth: '2026-03', clientId: 2, axis: 'settlementItems' };
  const [lines] = await Promise.all([call('W031', march, 200, '01000000002'), official()]);
  assert.deepEqual(lines, [
    { menuName: '일반', quantity: 116, amount: 2320000 },
    { menuName: '운송비', quantity: 3, amount: 50000 }
  ]);
  assert.equal(
    (await call('W031', { ...march, axis: 'settlement' }, 200, '01000000002'))[0].lineAmount,
    2370000
  );
  report.concurrentSalesAxes = 6;
}
