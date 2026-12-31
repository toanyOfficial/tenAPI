import { expect } from '../resources/input.js';
import { targets, render, seoulParts } from './schedule.js';
const money = (n) => Number(n).toLocaleString('ko-KR');
async function one(c, sql, id) {
  const [[row]] = await c.execute(sql, [id]);
  expect(row);
  return row;
}
async function summary(c, id, preview = false) {
  return one(
    c,
    `SELECT h.id,h.phone,h.title,h.sender,h.cancel_yn,
 DATE_FORMAT(CONVERT_TZ(h.order_date,'+00:00','+09:00'),'%Y-%m-%d') orderDate,
 DATE_FORMAT(CONVERT_TZ(h.order_date,'+00:00','+09:00'),'%H:%i') orderTime,
 COALESCE(SUM(CASE WHEN i.item_type='PRODUCT' THEN d.quantity ELSE 0 END),0) totalQty,
 COALESCE(SUM(d.quantity*d.unit_price),0) totalAmount,
 GROUP_CONCAT(CASE WHEN i.item_type IN ('PRODUCT','GOODS') THEN CONCAT(${preview ? 'COALESCE(d.menu_name,i.name)' : 'd.menu_name'},' ',d.quantity,'개') END ORDER BY d.id SEPARATOR ', ') items
 FROM dandorak_order_header h LEFT JOIN dandorak_order_detail d ON d.header_id=h.id
 LEFT JOIN dandorak_item i ON i.id=d.item_id WHERE h.id=? GROUP BY h.id`,
    id
  );
}
function variables(o, now) {
  const today = seoulParts(now).date,
    tomorrow = seoulParts(new Date(+now + 86400000)).date;
  return {
    order_id: o.id,
    order_date: o.orderDate + ' ' + o.orderTime,
    order_time: o.orderTime,
    total_qty: Number(o.totalQty),
    total_amount: money(o.totalAmount),
    title: o.title ?? '-',
    items: o.items ?? '-',
    date_label: o.orderDate === today ? '당일' : o.orderDate === tomorrow ? '내일' : ''
  };
}
export async function diagnostics(c, { rules }, now, orderId) {
  const config = Object.entries(targets).map(([ruleCode, target]) => {
    const r = rules.get(ruleCode);
    return {
      ruleCode,
      enabled: !!(r?.ruleEnabled && r.templateEnabled && r.targetType === target && r.templateCode),
      template: r?.templateCode ?? null,
      url: r?.targetUrlTemplate ?? null
    };
  });
  const data = { config, offsetMinutes: 540 };
  if (!orderId) return data;
  let o;
  try {
    o = await summary(c, orderId, true);
  } catch (e) {
    if (e.status === 404) return { ...data, found: false };
    throw e;
  }
  const v = variables(o, now);
  const jobs = ['ORDER_CONFIRMED_CUSTOMER', ...(v.date_label ? ['NEAR_DATE_ORDER_CREATED_ADMIN'] : [])].map(
    (ruleCode) => {
      const r = rules.get(ruleCode);
      return r
        ? {
            ruleCode,
            title: render(r.titleTemplate, v),
            body: render(r.bodyTemplate, v),
            targetUrl: r.targetUrlTemplate ? render(r.targetUrlTemplate, v) : null
          }
        : { ruleCode, ruleFound: false };
    }
  );
  return { ...data, found: true, jobs };
}
async function ledger(c, id) {
  const r = await one(
    c,
    'SELECT ledger_key,order_id,previous_balance,payment_amount,order_amount,adjustment_amount,current_balance,UNIX_TIMESTAMP(updated_at)*1000 stamp FROM dandorak_ledger WHERE id=?',
    id
  );
  const calculation =
    (r.order_id ? '주문번호 ' + r.order_id + ' : ' : '') +
    '기존잔액 ' +
    money(r.previous_balance) +
    '원 + 결제금액 ' +
    money(r.payment_amount) +
    '원 - 주문금액 ' +
    money(r.order_amount) +
    '원 + 조정금액 ' +
    money(r.adjustment_amount) +
    '원 = 현재잔액 ' +
    money(r.current_balance) +
    '원';
  return {
    ruleCode: 'LEDGER_UPDATED_USER',
    referenceType: 'LEDGER',
    referenceId: id,
    orderId: r.order_id,
    targetKey: r.ledger_key,
    variables: { current_balance: money(r.current_balance), calculation },
    dedupKey: 'LEDGER_UPDATED:' + id + ':' + r.stamp
  };
}
export async function events(
  c,
  repo,
  now,
  { event, referenceId: id, menuQuantityChanged, completion, before },
  key
) {
  const send = async (input) => ({ ruleCode: input.ruleCode, ...(await repo.enqueue(input)) });
  if (event === 'LEDGER_UPDATED') return [await send(await ledger(c, id))];
  let referenceType = 'ORDER',
    orderId = id,
    suffix = '';
  if (event === 'QUOTE_UPDATED') {
    const r = await one(
      c,
      'SELECT order_header_id,UNIX_TIMESTAMP(updated_at)*1000 stamp FROM dandorak_quote_header WHERE id=?',
      id
    );
    referenceType = 'QUOTE';
    orderId = r.order_header_id;
    suffix = ':' + r.stamp;
  }
  if (event === 'PAYMENT_COMPLETED') {
    const r = await one(
      c,
      'SELECT order_id,completed_yn,tax_completed_yn FROM order_payment_request WHERE id=?',
      id
    );
    expect(completion === 'tax' ? r.tax_completed_yn : r.completed_yn, 'NOT_COMPLETED', 409);
    referenceType = 'PAYMENT_REQUEST';
    orderId = r.order_id;
    suffix = completion === 'tax' ? ':세금계산서/현금영수증 발행' : ':결제 업무 완료';
  }
  const o = await summary(c, orderId);
  const v = variables(o, now);
  if (event === 'DRIVER_ASSIGNED') {
    if (!o.sender || o.sender === before) return [];
    suffix = ':' + (before ?? 0) + ':' + o.sender + ':' + key;
  }
  if (event === 'ORDER_UPDATED') {
    v.diff = '주문 정보가 변경되었습니다.';
    suffix = ':' + key;
  }
  if (event === 'ORDER_CANCELLED') expect(o.cancel_yn === 1, 'NOT_CANCELLED', 409);
  const base = event === 'ORDER_CREATED' ? 'ORDER_CONFIRMED' : event;
  const modal = ['ORDER_CREATED', 'ORDER_UPDATED', 'QUOTE_UPDATED'].includes(event);
  const payload = modal
    ? { order_id: orderId, open_modal: true }
    : event === 'DRIVER_ASSIGNED'
      ? { order_id: orderId }
      : undefined;
  const order_summary = "'" + o.orderDate + '-' + o.totalQty + '개-' + money(o.totalAmount) + "원'";
  const vars =
    referenceType === 'QUOTE'
      ? { order_summary, order_id: orderId }
      : referenceType === 'PAYMENT_REQUEST'
        ? { order_summary, completion_label: suffix.slice(1) }
        : v;
  const input = { referenceType, referenceId: id, orderId, payload, variables: vars };
  const first = await send({
    ...input,
    targetKey: o.phone,
    ruleCode: base + '_CUSTOMER',
    dedupKey: base + ':' + id + suffix
  });
  const near =
    event === 'ORDER_CREATED'
      ? first.created || first.reason === 'DUPLICATE'
      : event === 'ORDER_CANCELLED' || (event === 'ORDER_UPDATED' && menuQuantityChanged);
  if (!near || !v.date_label) return [first];
  return [
    first,
    await send({
      ...input,
      ruleCode: 'NEAR_DATE_' + event + '_ADMIN',
      dedupKey: 'NEAR_DATE_' + event + ':' + id + suffix
    })
  ];
}
