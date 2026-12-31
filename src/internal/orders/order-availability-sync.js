// Adapted from dandorak_web e8514ac, lib/order-availability-sync.ts
import { sql } from 'drizzle-orm';
const rowsOf = (result) => {
  if (Array.isArray(result)) return Array.isArray(result[0]) ? result[0] : result;
  return result.rows ?? [];
};
const numberOf = (value) => {
  const number = Number(value ?? 0);
  return Number.isFinite(number) ? number : 0;
};
const getOrderTimeBucket = (time) => {
  if (/^1[0-4]:[0-5]\d$/.test(time)) return 'lunch';
  if (/^(15|16|17|18):[0-5]\d$/.test(time)) return 'afternoon';
  return null;
};
async function fetchOrderAvailabilityTotals(executor, { date, bucket }) {
  const bucketStart = bucket === 'lunch' ? '10:00:00' : '15:00:00';
  const bucketEnd = bucket === 'lunch' ? '15:00:00' : '19:00:00';
  const result = await executor.execute(sql`
    select
      count(distinct oh.id) as orderCount,
      coalesce(sum(coalesce(od.unit_price, 0) * coalesce(od.quantity, 0)), 0) as orderAmount,
      coalesce(sum(coalesce(od.quantity, 0)), 0) as totalQuantity
    from dandorak_order_header oh
    left join dandorak_order_detail od on od.header_id = oh.id
    where coalesce(oh.cancel_yn, 0) = 0
      and date_format(convert_tz(oh.order_date, '+00:00', '+09:00'), '%Y-%m-%d') = ${date}
      and time(convert_tz(oh.order_date, '+00:00', '+09:00')) >= ${bucketStart}
      and time(convert_tz(oh.order_date, '+00:00', '+09:00')) < ${bucketEnd}
  `);
  const row = rowsOf(result)[0] ?? {};
  return {
    orderCount: numberOf(row.orderCount),
    orderAmount: numberOf(row.orderAmount),
    totalQuantity: numberOf(row.totalQuantity)
  };
}
const automaticOrderAvailabilityStatus = (count) =>
  count >= 15 ? 'closed' : count >= 10 ? 'busy' : 'smooth';
async function readOrderAvailability(executor, slot) {
  const totals = await fetchOrderAvailabilityTotals(executor, slot);
  const [row] = rowsOf(
    await executor.execute(
      sql`select status, manual_yn as isManual from order_availability where order_date=${slot.date} and time_slot=${slot.bucket}`
    )
  );
  if (
    row &&
    (!['smooth', 'busy', 'closed'].includes(String(row.status)) || ![0, 1].includes(Number(row.isManual)))
  )
    throw new Error('INVALID_ORDER_AVAILABILITY_STATUS');
  const isManual = !!row && Number(row.isManual) === 1;
  return {
    ...totals,
    isManual,
    status: isManual ? row.status : automaticOrderAvailabilityStatus(totals.orderCount)
  };
}
async function refreshOrderAvailability(executor, slot) {
  const totals = await fetchOrderAvailabilityTotals(executor, slot);
  const automaticStatus = automaticOrderAvailabilityStatus(totals.orderCount);
  await executor.execute(sql`
    insert into order_availability (
      order_date, time_slot, status, manual_yn, created_at, created_by, updated_at, updated_by
    ) values (${slot.date}, ${slot.bucket}, ${automaticStatus}, 0, now(), 'system', now(), 'system')
    on duplicate key update
      status = if(manual_yn = 0, values(status), status),
      updated_at = if(manual_yn = 0, values(updated_at), updated_at),
      updated_by = if(manual_yn = 0, 'system', updated_by)
  `);
  const result = await executor.execute(sql`
    select status, manual_yn as isManual
    from order_availability
    where order_date = ${slot.date} and time_slot = ${slot.bucket}
    for update
  `);
  const row = rowsOf(result)[0];
  if (
    !row ||
    (row.status !== 'smooth' && row.status !== 'busy' && row.status !== 'closed') ||
    (Number(row.isManual) !== 0 && Number(row.isManual) !== 1)
  ) {
    throw new Error('INVALID_ORDER_AVAILABILITY_STATUS');
  }
  return { ...totals, status: row.status, isManual: Number(row.isManual) === 1 };
}
async function fetchOrderAvailabilitySlot(executor, orderId) {
  const result = await executor.execute(sql`
    select
      date_format(convert_tz(order_date, '+00:00', '+09:00'), '%Y-%m-%d') as orderDate,
      date_format(convert_tz(order_date, '+00:00', '+09:00'), '%H:%i') as orderTime
    from dandorak_order_header where id = ${orderId}
    for update
  `);
  const row = rowsOf(result)[0];
  const bucket = getOrderTimeBucket(String(row?.orderTime ?? ''));
  return row && bucket ? { date: String(row.orderDate), bucket } : null;
}
async function syncOrderAvailability(executor, orderId, previousSlot = null) {
  const currentSlot = await fetchOrderAvailabilitySlot(executor, orderId);
  const slots = new Map();
  for (const slot of [previousSlot, currentSlot]) {
    if (slot) slots.set(`${slot.date}|${slot.bucket}`, slot);
  }
  for (const [, slot] of [...slots].sort(([a], [b]) => a.localeCompare(b))) {
    await refreshOrderAvailability(executor, slot);
  }
}
export {
  automaticOrderAvailabilityStatus,
  fetchOrderAvailabilitySlot,
  getOrderTimeBucket,
  readOrderAvailability,
  refreshOrderAvailability,
  syncOrderAvailability
};
