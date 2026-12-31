import { deliverNext } from '../../src/internal/orders/outbox.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { request } from '../s2/client.js';
import { orderRoutes } from '../../src/internal/orders/routes.js';
import { onsite } from '../../src/internal/orders/index.js';

export function orderAccounts(token) {
  return orderRoutes.map((r) => ({
    service: 'orders' + r.id,
    tenant: 'tenant',
    token: token(),
    signingKey: token(),
    scopes: r.write ? [r.scope, 'operation:read'] : [r.scope, 'payment:sensitive']
  }));
}
export async function seedOrders(db) {
  for (const sql of readFileSync(new URL('./schema.sql', import.meta.url), 'utf8').split(/;\s*\n/))
    if (sql.trim()) await db.query(sql);
}
const phone = '01000000000';
const region = { province: '서울', district: '중구' };
const date = '2034-01-02';
const payment = { paymentMethod: 'CARD_ONSITE', receiptType: 'NONE' };
const order = {
  orderDateTime: date + 'T12:00',
  phone,
  title: 'fixture',
  ...region,
  checklistIds: [],
  items: [{ itemId: 1, menuName: 'test', quantity: 2 }],
  paymentRequest: payment
};
export async function exerciseOrders(url, accounts, db, report, official, push) {
  const seen = new Set();
  async function call(
    n,
    x = {},
    id = 1,
    status = 200,
    key = randomUUID(),
    subject = phone,
    account = accounts.find((a) => a.service === 'ordersW' + String(n).padStart(3, '0'))
  ) {
    report.phase = 's4-W' + n;
    const r = request(account, n, x, id, key, subject);
    const response = await fetch(url + r.url, r.init);
    const result = await response.json();
    assert.equal(response.status, status, 'W' + n + ' ' + response.status + ' ' + result.error?.code);
    if (status === 200) seen.add(n);
    return result.data;
  }
  const rows = async (sql, args = []) => (await db.query(sql, args))[0];
  const count = async (table) => Number((await rows('SELECT COUNT(*) n FROM ' + table))[0].n);
  const evalInput = { date, time: '12:00', ...region };
  assert.equal((await call(69, evalInput)).orderCount, 0);
  await call(78, order, 1, 403, randomUUID(), '01000000001');
  // Force a failure after header, detail, quote, payment and survey insertion.
  const tables = [
    'dandorak_order_header',
    'dandorak_order_detail',
    'dandorak_quote_header',
    'dandorak_quote_detail',
    'order_payment_request',
    'marketing_result',
    'tenapi_order_events',
    'order_availability'
  ];
  const sizes = () => Promise.all(tables.map(count));
  const initial = await sizes();
  await rows('ALTER TABLE marketing_result ADD UNIQUE KEY fail_test(order_id,q_id)');
  const survey = { qId: '1', aId: '1' };
  await call(78, { ...order, marketingResults: [survey, survey] }, 1, 409);
  assert.deepEqual(await sizes(), initial);
  await rows('ALTER TABLE marketing_result DROP KEY fail_test');
  await rows("UPDATE order_availability SET manual_yn=1,status='closed' WHERE order_date=?", [date]);
  await call(78, order, 1, 409);
  assert.equal((await call(69, evalInput)).status, 'closed');
  await rows('UPDATE order_availability SET manual_yn=0 WHERE order_date=?', [date]);
  const key = randomUUID();
  const [first, regular] = await Promise.all([
    call(78, { ...order, marketingResults: [{ qId: '1', aId: '1' }] }, 1, 200, key),
    call(80, {
      clientId: 1,
      orderDate: date,
      departTime: '1200',
      detailedAddress: '',
      remarks: '',
      rows: [{ itemId: 1, qty: 2 }]
    }),
    official()
  ]);
  const id = first.headerId;
  assert.notEqual(id, regular.headerId);
  assert.equal(first.totalAmount, 4000);
  const eventRows = await rows('SELECT event_type FROM tenapi_order_events');
  assert.equal(eventRows.filter((r) => r.event_type === 'ORDER_CREATED').length, 2);
  assert.deepEqual(
    await call(78, { ...order, marketingResults: [{ qId: '1', aId: '1' }] }, 1, 200, key),
    first
  );
  assert.equal(await count('marketing_result'), 1);
  assert.equal((await call(69, evalInput)).orderCount, 2);
  assert.equal(
    (
      await rows('select count(*) n from order_payment_request where order_id in (?,?)', [
        id,
        regular.headerId
      ])
    )[0].n,
    2
  );
  await call(70, { version: 0, detailedAddress: 'test', remarks: 'memo' }, id);
  await call(70, { version: 0, detailedAddress: 'test', remarks: 'old' }, id, 409);
  assert.equal((await call(71, { version: '2000-01-01 00:00:00' }, id)).processed, false);
  await call(72, { latitude: 37, longitude: 127 }, id);
  assert.equal((await call(73, { senderId: 1, idx: 2 }, id)).before, null);
  await call(
    74,
    {
      date,
      completeFlag: '0',
      idx: 1,
      title: 'test',
      sender: 1,
      departTime: '1200',
      orderTime: '1500',
      receiver: null,
      remarks: '',
      checklistIds: []
    },
    id
  );
  assert.equal((await call(69, evalInput)).orderCount, 1);
  await call(75, { officePaymentYn: 1 }, id);
  let { version } = await call(76, {}, id);
  const cancel = { expectedCancelled: false, cancelled: true, version };
  version = (await call(77, cancel, id)).version;
  await call(77, cancel, id, 409);
  await call(85, { payment }, id, 409);
  await call(77, { expectedCancelled: true, cancelled: false, version }, id);
  const { quoteId } = await call(81, {}, id);
  const quote = {
    title: 'edit',
    client_name: 'test',
    phone,
    address: null,
    discount_amount: 1,
    memo: null,
    details: [{ menu_name: 'fixed', quantity: 2, unit_price: 100, sort_order: 1 }]
  };
  await call(82, quote, quoteId);
  const { paymentRequestId: p } = await call(
    85,
    { payment: { paymentMethod: 'BANK_TRANSFER', receiptType: 'TAX_INVOICE' } },
    id
  );
  const byOrder = await call(83, { orderId: id });
  assert.equal(byOrder.length, 2);
  assert.ok((await call(83, { orderId: id, monthly: true })).length >= 2);
  assert.ok((await call(83, { startDate: date, endDate: date })).some((r) => r.orderId === id));
  assert.equal((await call(84, {}, p)).completedYn, false);
  await call(87, { completed: true }, p);
  version = (await call(88, { completed: true }, p)).version;
  assert.equal((await call(84, {}, p)).taxCompletedYn, true);
  await rows('UPDATE dandorak_item SET price=3000 WHERE id=1');
  const updated = await call(79, { ...order, version }, id);
  assert.equal(updated.paymentRequestCount, 2);
  assert.equal(
    (await rows('SELECT unit_price FROM dandorak_order_detail WHERE header_id=? AND item_id=1', [id]))[0]
      .unit_price,
    2000
  );
  await rows('UPDATE dandorak_item SET price=2000 WHERE id=1');
  assert.equal((await call(84, {}, p)).completedYn, true);
  assert.equal((await call(84, {}, p)).taxCompletedYn, true);
  assert.deepEqual(await rows('SELECT final_amount FROM dandorak_quote_header WHERE id=?', [quoteId]), [
    { final_amount: 199 }
  ]);
  await call(86, { orderId: regular.headerId }, p, 404);
  await call(86, { orderId: id }, p);
  await rows(
    'CREATE TABLE quote_guard(quote_id bigint, FOREIGN KEY(quote_id) REFERENCES dandorak_quote_header(id))'
  );
  await rows('INSERT INTO quote_guard VALUES(?)', [quoteId]);
  await call(128, {}, quoteId, 409);
  assert.equal(
    (await rows('SELECT count(*) n FROM dandorak_quote_detail WHERE quote_header_id=?', [quoteId]))[0].n,
    1
  );
  await rows('DROP TABLE quote_guard');
  assert.equal((await call(128, {}, quoteId)).deleted, true);
  await call(126, {}, 1, 403, randomUUID(), phone, push[1]);
  // Exercise the same business SQL on either side of midnight in Seoul.
  await db.beginTransaction();
  try {
    await rows('UPDATE order_payment_request SET completed_yn=1');
    await rows(`INSERT INTO dandorak_order_header(id,phone,order_date,cancel_yn,office_payment_yn) VALUES
 (901,'000','2026-12-30 15:00:00',0,0),(902,'000','2026-12-31 14:59:59',0,0),
 (903,'000','2026-12-31 15:00:00',0,0),(904,'000','2026-12-31 01:00:00',1,0),(905,'000','2026-12-31 01:00:00',0,1)`);
    await rows(`INSERT INTO order_payment_request(order_id,payment_method) VALUES
 (901,'CARD_ONSITE'),(902,'CARD_ONSITE'),(902,'CASH'),(903,'CARD_ONSITE'),(904,'CARD_ONSITE'),(905,'CARD_ONSITE')`);
    const boundary = [];
    for (const day of ['2026-12-31', '2027-01-01', '2027-01-01'])
      boundary.push((await onsite(db, day)).updated);
    assert.deepEqual(boundary, [0, 2, 0]);
    assert.deepEqual(
      (
        await rows(
          'SELECT order_id FROM order_payment_request WHERE order_id>=901 AND completed_yn=1 ORDER BY order_id'
        )
      ).map((r) => r.order_id),
      [901, 902]
    );
    await rows('UPDATE order_payment_request SET completed_yn=0 WHERE order_id=901');
    assert.equal((await onsite(db, '2027-01-03')).updated, 0);
    assert.equal((await onsite(db, '2027-01-01')).updated, 1);
    report.onsiteBoundary = boundary;
  } finally {
    await db.rollback();
  }
  await rows(
    "INSERT INTO dandorak_order_header(phone,order_date,cancel_yn,office_payment_yn) VALUES('000',UTC_TIMESTAMP()-INTERVAL 1 DAY,0,0)"
  );
  const batchId = (await rows('SELECT LAST_INSERT_ID() id'))[0].id;
  const inserted = await rows(
    "INSERT INTO order_payment_request(order_id,payment_method) VALUES (?,'CARD_ONSITE'),(?,'CARD_ONSITE')",
    [batchId, batchId]
  );
  const batchKey = randomUUID();
  const complete = await call(126, {}, 1, 200, batchKey);
  assert.deepEqual(await call(126, {}, 1, 200, batchKey), complete);
  assert.ok(complete.updated >= 2);
  assert.equal((await call(126)).updated, 0);
  await call(87, { completed: false }, inserted.insertId);
  assert.equal((await call(126)).updated, 1);
  assert.equal(complete.task, 'COMPLETE_ONSITE_CARD_PAYMENTS');
  assert.ok((await count('tenapi_order_events')) > 0);
  const bridge = async (route, actor, path, x, key) => {
    const account = push.find((a) => a.scopes.includes('W064:write'));
    const r = request(account, 64, x, 1, key, actor.subject);
    const res = await fetch(url + r.url, r.init);
    const response = await res.json();
    return { status: res.status, data: response.data };
  };
  assert.equal(await deliverNext(db, bridge, 'tenant'), true);
  assert.equal(
    (await rows('SELECT count(*) n FROM tenapi_order_events WHERE processed_at IS NOT NULL'))[0].n,
    1
  );
  assert.equal(seen.size, 22);
  report.s4 = { routes: seen.size };
}
