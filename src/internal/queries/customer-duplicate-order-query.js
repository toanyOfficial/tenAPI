import { sql, eq, and, asc } from 'drizzle-orm';
import { dandorakItem, dandorakOrderDetail, dandorakOrderHeader } from './schema.js';
import { duplicateOrderPhone, isDuplicateOrderDate } from './customer-duplicate-orders.js';
import { db } from './context.js';

function customerDuplicateOrderQuery(phone, date, database = db) {
  return database
    .select({
      id: dandorakOrderHeader.id,
      orderDate: sql`date_format(convert_tz(${dandorakOrderHeader.orderDate}, '+00:00', '+09:00'), '%Y-%m-%d')`,
      orderTime: sql`date_format(convert_tz(${dandorakOrderHeader.orderDate}, '+00:00', '+09:00'), '%H:%i')`,
      detailId: dandorakOrderDetail.id,
      menu: sql`coalesce(nullif(${dandorakOrderDetail.menuName}, ''), ${dandorakItem.name}, '메뉴 정보 없음')`,
      quantity: dandorakOrderDetail.quantity,
      itemType: dandorakItem.itemType
    })
    .from(dandorakOrderHeader)
    .leftJoin(dandorakOrderDetail, eq(dandorakOrderDetail.headerId, dandorakOrderHeader.id))
    .leftJoin(dandorakItem, eq(dandorakItem.id, dandorakOrderDetail.itemId))
    .where(
      and(
        eq(dandorakOrderHeader.cancelYn, 0),
        sql`replace(replace(${dandorakOrderHeader.phone}, '-', ''), ' ', '') = ${duplicateOrderPhone(phone)}`,
        sql`date(convert_tz(${dandorakOrderHeader.orderDate}, '+00:00', '+09:00')) = ${date}`
      )
    )
    .orderBy(asc(dandorakOrderHeader.orderDate), asc(dandorakOrderHeader.id), asc(dandorakOrderDetail.id));
}
async function fetchCustomerDuplicateOrders(phone, date) {
  if (!duplicateOrderPhone(phone) || !isDuplicateOrderDate(date)) return [];
  const rows = await customerDuplicateOrderQuery(phone, date);
  return summarizeCustomerDuplicateOrders(rows);
}
function summarizeCustomerDuplicateOrders(rows) {
  const orders = new Map();
  for (const row of rows) {
    let order = orders.get(row.id);
    if (!order) {
      order = { id: row.id, orderDate: row.orderDate, orderTime: row.orderTime, items: [], totalQuantity: 0 };
      orders.set(row.id, order);
    }
    if (row.detailId == null || row.itemType?.toUpperCase() === 'SERVICE') continue;
    const quantity = Math.max(Number(row.quantity ?? 0), 0);
    order.items.push({ menu: row.menu, quantity });
    order.totalQuantity += quantity;
  }
  return [...orders.values()];
}

export { customerDuplicateOrderQuery, fetchCustomerDuplicateOrders, summarizeCustomerDuplicateOrders };
