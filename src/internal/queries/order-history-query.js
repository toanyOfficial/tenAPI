import { or, sql, eq, and, desc } from 'drizzle-orm';
import { alias } from 'drizzle-orm/mysql-core';
import { dandorakOrderHeader } from './schema.js';

const orderActivityAt = sql`coalesce(
  greatest(${dandorakOrderHeader.createdAt}, ${dandorakOrderHeader.lastModifiedAt}),
  ${dandorakOrderHeader.lastModifiedAt}, ${dandorakOrderHeader.createdAt}, ${dandorakOrderHeader.orderDate}
)`;
const orderHistorySelection = {
  id: dandorakOrderHeader.id,
  orderDate: sql`date_format(convert_tz(${dandorakOrderHeader.orderDate}, '+00:00', '+09:00'), '%Y-%m-%d %H:%i')`,
  title: dandorakOrderHeader.title,
  phone: dandorakOrderHeader.phone,
  address: dandorakOrderHeader.address
};
function orderHistoryWhere(search = '', phone, customerOrderId, customerPhone) {
  const match = alias(dandorakOrderHeader, 'history_match');
  const keyword = search.trim();
  const phoneDigits = /^[\d\s-]+$/.test(keyword) ? keyword.replace(/[\s-]/g, '') : '';
  const orderId = /^#?\d+$/.test(keyword) ? Number(keyword.replace(/^#/, '')) : null;
  const searchFilter = keyword
    ? or(
        sql`locate(${keyword}, ${dandorakOrderHeader.title}) > 0`,
        phoneDigits ? sql`replace(${dandorakOrderHeader.phone}, '-', '') = ${phoneDigits}` : void 0,
        phoneDigits ? sql`replace(${dandorakOrderHeader.receiverPhone}, '-', '') = ${phoneDigits}` : void 0,
        orderId !== null && Number.isSafeInteger(orderId) ? eq(dandorakOrderHeader.id, orderId) : void 0
      )
    : void 0;
  const customerDigits = customerPhone?.replace(/\D/g, '');
  const customerFilter = customerDigits
    ? sql`replace(${dandorakOrderHeader.phone}, '-', '') = ${customerDigits}`
    : customerOrderId != null
      ? sql`replace(${dandorakOrderHeader.phone}, '-', '') in (
    select replace(${match.phone}, '-', '') from ${dandorakOrderHeader} as ${match}
    where ${and(eq(match.cancelYn, 0), eq(match.id, customerOrderId))}
  )`
      : void 0;
  const scopedPhone = phone?.replace(/\D/g, '');
  return and(
    eq(dandorakOrderHeader.cancelYn, 0),
    phone != null ? sql`replace(${dandorakOrderHeader.phone}, '-', '') = ${scopedPhone ?? ''}` : void 0,
    keyword ? searchFilter : customerFilter
  );
}
const orderHistoryOrderBy = (sort) => [
  desc(sort === 'order_date' ? dandorakOrderHeader.orderDate : orderActivityAt),
  desc(dandorakOrderHeader.id)
];
function orderHistoryPagination(limit = 10, offset = 0) {
  return {
    limit: Number.isFinite(limit) ? Math.min(Math.max(Math.trunc(limit), 1), 50) : 10,
    offset: Number.isFinite(offset) ? Math.max(Math.trunc(offset), 0) : 0
  };
}

export {
  orderActivityAt,
  orderHistoryOrderBy,
  orderHistoryPagination,
  orderHistorySelection,
  orderHistoryWhere
};
