import { selectableItemIds } from '../queries/order-queries.js';
import { command } from '../resources/commands.js';
import { Problem, expect } from '../resources/input.js';
import { requireValue as check } from '../input.js';
import { snapshot } from '../queries/context.js';
import { bind } from './db.js';
import { validate } from './input.js';
import { prepare } from './checkout.js';
import { calculateOrderAvailability } from './customer-order-availability.js';
import { notificationWriteValues } from './order-notification.js';
import { createRegularOrder, RegularOrderValidationError } from './regular-order-queries.js';
import * as orders from './order-queries.js';
import * as quotes from './quote-queries.js';
import * as payments from './payment-request-queries.js';

async function one(c, sql, args = []) {
  const [[row]] = await c.execute(sql, args);
  expect(row);
  return row;
}
async function read(n, x, id, actor) {
  if (n === 83 && !x.orderId) return payments.fetchPaymentRequests(x);
  expect(actor.scopes.includes('payment:sensitive'), 'FORBIDDEN', 403);
  if (n === 83)
    return x.monthly
      ? payments.fetchMonthlyPaymentRequests(x.orderId)
      : payments.paymentDetails(x.orderId, true);
  const [detail] = await payments.paymentDetails(id);
  expect(detail);
  return detail;
}
export async function onsite(c, today) {
  const [result] = await c.execute(
    `UPDATE order_payment_request p JOIN dandorak_order_header h ON h.id=p.order_id
 SET p.completed_yn=1 WHERE p.payment_method='CARD_ONSITE' AND p.completed_yn=0 AND h.cancel_yn=0 AND h.office_payment_yn=0
 AND h.order_date>=DATE_SUB(CAST(? AS DATETIME),INTERVAL 33 HOUR)
 AND h.order_date<DATE_SUB(CAST(? AS DATETIME),INTERVAL 9 HOUR)`,
    [today, today]
  );
  return { task: 'COMPLETE_ONSITE_CARD_PAYMENTS', updated: result.affectedRows, errors: 0 };
}
async function mutate(c, tx, n, id, x, a, batchDay, protectMappings) {
  // One database row orders slot recalculation, ID allocation and child writes across instances.
  await one(c, 'SELECT id FROM tenapi_order_gate WHERE id=1 FOR UPDATE');
  if (n === 126) {
    expect(batchDay, 'UNKNOWN_RESULT', 503);
    return onsite(c, batchDay);
  }
  if (n === 69) return calculateOrderAvailability(x, 'refresh', tx, true);
  const event = async (event, referenceId, extra = {}) => {
    await c.execute('INSERT INTO tenapi_order_events(event_type,reference_id,attributes) VALUES (?,?,?)', [
      event,
      referenceId,
      JSON.stringify(extra)
    ]);
  };
  if (n === 78 || n === 80) {
    if (n === 80) {
      const { today, tomorrow, hour } = await one(
        c,
        "SELECT DATE_FORMAT(UTC_TIMESTAMP()+INTERVAL 9 HOUR,'%Y-%m-%d') today,DATE_FORMAT(UTC_TIMESTAMP()+INTERVAL 33 HOUR,'%Y-%m-%d') tomorrow,HOUR(UTC_TIMESTAMP()+INTERVAL 9 HOUR) hour"
      );
      expect(x.orderDate !== today && (x.orderDate !== tomorrow || hour < 16), 'CUTOFF', 409);
      const client = await one(c, 'SELECT phone,manager_phone FROM dandorak_client WHERE id=? FOR SHARE', [
        x.clientId
      ]);
      expect(
        a.scopes.includes('contract:admin') ||
          (a.scopes.includes('contract:manager') ? client.manager_phone : client.phone)?.replace(
            /\D/g,
            ''
          ) === a.subject,
        'FORBIDDEN',
        403
      );
      if (!a.scopes.includes('contract:admin')) {
        const allowed = new Set(await selectableItemIds(client.phone));
        const aliasIds = x.rows.map((r) => r.itemClientId).filter(Boolean);
        const aliases = aliasIds.length
          ? (
              await c.query('SELECT id,id_item_dandorak FROM dandorak_item_client WHERE id IN (?)', [
                aliasIds
              ])
            )[0]
          : [];
        const map = new Map(aliases.map((r) => [r.id, r.id_item_dandorak]));
        expect(
          x.rows.every((r) => allowed.has(r.itemId ?? map.get(r.itemClientId))),
          'MENU_DENIED',
          403
        );
      }
    } else await prepare(c, tx, a, x);
    const { nextId } = await one(
      c,
      'SELECT GREATEST(last_id,COALESCE((SELECT MAX(id) FROM dandorak_order_header),0))+1 nextId FROM tenapi_order_gate WHERE id=1'
    );
    expect(Number.isSafeInteger(nextId), 'ID_EXHAUSTED', 409);
    await c.execute('UPDATE tenapi_order_gate SET last_id=? WHERE id=1', [nextId]);
    const payload = { ...x, createdBy: a.subject, updatedBy: a.subject, headerId: nextId };
    const result = n === 78 ? await orders.createOrder(payload) : await createRegularOrder(payload);
    await event('ORDER_CREATED', nextId);
    return { ...result, version: 0 };
  }
  const quote = n === 82 || n === 128,
    payment = n >= 86 && n <= 88;
  let orderId = id;
  if (quote)
    orderId = (await one(c, 'SELECT order_header_id FROM dandorak_quote_header WHERE id=?', [id]))
      .order_header_id;
  if (payment)
    orderId = (await one(c, 'SELECT order_id FROM order_payment_request WHERE id=?', [id])).order_id;
  const h = await one(
    c,
    `SELECT id,phone,cancel_yn,sender,notify_status,remarks,detailedAddress,DATE_FORMAT(updated_at,'%Y-%m-%d %H:%i:%s') stamp,
 DATE_FORMAT(order_date+INTERVAL 9 HOUR,'%Y-%m-%d') day FROM dandorak_order_header WHERE id=? FOR UPDATE`,
    [orderId]
  );
  if (n === 79 && !a.scopes.includes('checkout:admin'))
    expect(h.phone.replace(/\D/g, '') === a.subject, 'FORBIDDEN', 403);
  if ([72, 73, 74, 76, 79, 85].includes(n)) expect(h.cancel_yn === 0, 'ORDER_CANCELLED', 409);
  await c.execute(
    'INSERT INTO tenapi_order_versions(order_id,revision) VALUES (?,0) ON DUPLICATE KEY UPDATE revision=revision',
    [orderId]
  );
  const { revision } = await one(
    c,
    'SELECT revision FROM tenapi_order_versions WHERE order_id=? FOR UPDATE',
    [orderId]
  );
  if ([70, 77, 79].includes(n)) expect(x.version === revision, 'STALE_VERSION', 409);
  // The shared order gate is still held. A matched quote must be released by finance first.
  if (protectMappings && (quote || n === 79 || (n === 77 && x.cancelled && !h.cancel_yn))) {
    const [[mapped]] = await c.execute(
      `SELECT q.id FROM dandorak_quote_header q
       WHERE q.order_header_id=? AND (?=0 OR q.id=?)
       AND (q.status<>'initial' OR EXISTS (
         SELECT 1 FROM dandorak_payment_order_map m WHERE m.quote_id=q.id
       )) LIMIT 1`,
      [orderId, quote ? id : 0, id]
    );
    expect(!mapped, 'MAPPING_CONFLICT', 409);
  }
  const save = async (data) => {
    await c.execute('UPDATE tenapi_order_versions SET revision=revision+1 WHERE order_id=?', [orderId]);
    return { ...data, version: revision + 1 };
  };
  switch (n) {
    case 70: {
      let meta;
      try {
        meta = JSON.parse(h.remarks);
      } catch {}
      const remarks = JSON.stringify({
        ...(meta && typeof meta === 'object' ? meta : {}),
        remarks: x.remarks
      });
      const notice = notificationWriteValues(h.day, 'UPDATE');
      await c.execute(
        'UPDATE dandorak_order_header SET detailedAddress=?,remarks=?,notify_status=COALESCE(?,notify_status),notify_type=COALESCE(?,notify_type) WHERE id=?',
        [x.detailedAddress, remarks, notice?.notifyStatus ?? null, notice?.notifyType ?? null, id]
      );
      break;
    }
    case 71:
      if (h.notify_status !== 1 || h.stamp !== x.version)
        return { processed: h.notify_status === 2, version: revision };
      await c.execute('UPDATE dandorak_order_header SET notify_status=2 WHERE id=?', [id]);
      return save({ processed: true });
    case 72:
      await orders.updateOrderHeaderCoordinates({ ...x, headerId: id });
      break;
    case 73:
      await orders.updateDeliveryMapOrderAssignment({ ...x, headerId: id });
      if (x.senderId && x.senderId !== h.sender) await event('DRIVER_ASSIGNED', id, { before: h.sender });
      return save({ before: h.sender });
    case 74:
      await orders.updateDeliveryOrder({ ...x, id });
      break;
    case 75:
      await orders.updateOrderOfficePaymentYn(id, x.officePaymentYn);
      break;
    case 76:
      await orders.markOrderPrinted(id);
      break;
    case 77:
      expect(Boolean(h.cancel_yn) === x.expectedCancelled, 'STATE_CONFLICT', 409);
      if (x.cancelled === x.expectedCancelled) return { cancelled: x.cancelled, version: revision };
      await orders.toggleOrderCancel(id, a.subject);
      if (x.cancelled) await event('ORDER_CANCELLED', id);
      return save({ cancelled: x.cancelled });
    case 79: {
      await prepare(c, tx, a, x, h);
      const result = await orders.updateOrder({ ...x, orderId: id, updatedBy: a.subject });
      await event('ORDER_UPDATED', id, { menuQuantityChanged: result.menuQuantityChanged });
      return save(result);
    }
    case 81:
      return save(await quotes.createQuoteByOrderHeaderId(id));
    case 82:
      await quotes.updateQuote({ ...x, quote_id: id });
      await event('QUOTE_UPDATED', id);
      break;
    case 128:
      return save({ deleted: await quotes.deleteQuote(id) });
    case 85: {
      const paymentRequestId = await payments.addPaymentRequest(id, x.payment);
      expect(paymentRequestId, 'INVALID_ORDER', 409);
      return save({ paymentRequestId });
    }
    case 86:
      expect(x.orderId === orderId);
      await payments.deletePaymentRequest(id, orderId);
      return save({ deleted: true });
    case 87:
    case 88: {
      const row = await one(
        c,
        'SELECT completed_yn,tax_completed_yn,receipt_type FROM order_payment_request WHERE id=? AND order_id=? FOR UPDATE',
        [id, orderId]
      );
      const tax = n === 88;
      if (tax) expect(['CASH_RECEIPT', 'TAX_INVOICE'].includes(row.receipt_type), 'NOT_APPLICABLE', 409);
      const changed = Boolean(tax ? row.tax_completed_yn : row.completed_yn) !== x.completed;
      if (!changed) return { changed, version: revision };
      await (tax ? payments.updatePaymentRequestTaxCompleted : payments.updatePaymentRequestCompleted)(
        id,
        x.completed
      );
      if (x.completed) await event('PAYMENT_COMPLETED', id, { completion: tax ? 'tax' : 'payment' });
      return save({ changed });
    }
    default:
      throw new Problem(404, 'NOT_FOUND');
  }
  return save({ updated: true });
}
export function ordersHandler(pool, protectMappings = false) {
  return async (route, actor, path, raw, key) => {
    const n = Number(route.id.slice(1)),
      id = Number(route.path.exec(path)[1] ?? 0);
    const x = validate(n, raw, actor);
    if (!route.write)
      return { status: 200, data: await snapshot(pool, (c) => bind(c, () => read(n, x, id, actor))) };
    check(typeof key === 'string' && /^[a-zA-Z0-9_-]{16,128}$/.test(key));
    return command(
      pool,
      actor,
      key,
      route.id,
      { id, x },
      async (c, batchDay) => {
        await c.query("SET SESSION time_zone='+00:00'");
        try {
          return await bind(c, (tx) => mutate(c, tx, n, id, x, actor, batchDay, protectMappings));
        } catch (e) {
          if (
            e instanceof RegularOrderValidationError ||
            /^(INVALID_DATE_TIME|failed to resolve item snapshots|existing_item_price_unavailable|item_price_unavailable|amount_out_of_range|일부 메뉴가|수거 일정|배송\/수거)/.test(
              e.message
            )
          )
            throw new Problem(422, 'INVALID_ORDER');
          throw e;
        }
      },
      { serializable: true }
    );
  };
}
