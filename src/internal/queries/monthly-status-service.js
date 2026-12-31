import { sql } from 'drizzle-orm';
import { fetchEmployeeSchedulesInRange } from './schedule-service.js';
import {
  getKstTodayTomorrow,
  ORDER_NOTIFY_STATUS,
  buildOrderNotificationDisplays
} from './order-notification.js';
import { db } from './context.js';

const rowsOf = (result) => {
  if (!Array.isArray(result)) return [];
  return Array.isArray(result[0]) ? result[0] : result;
};
async function fetchMonthlyStatus(startDate, endDate) {
  const [categoryResult, aggregateResult, summaryResult, employees] = await Promise.all([
    db.execute(sql`
      select category.id, category.name
      from dandorak_category category
      inner join dandorak_item_position position on position.category_id = category.id
      inner join dandorak_item item on item.id = position.item_id
      where item.item_type in ('PRODUCT', 'OTHER')
      group by category.id, category.name
      order by
        case category.id when 2 then 0 when 7 then 1 else 2 end asc,
        category.id asc
    `),
    db.execute(sql`
      select
        date_format(convert_tz(oh.order_date, '+00:00', '+09:00'), '%Y-%m-%d') as order_day,
        coalesce(sum(od.quantity), 0) as total_quantity,
        position.category_id,
        coalesce(category.name, '기타') as category_name
      from dandorak_order_header oh
      inner join dandorak_order_detail od on od.header_id = oh.id
      inner join dandorak_item item on item.id = od.item_id
      left join (
        select item_id, min(category_id) as category_id
        from dandorak_item_position
        group by item_id
      ) position on position.item_id = od.item_id
      left join dandorak_category category on category.id = position.category_id
      where oh.cancel_yn = 0
        and item.item_type in ('PRODUCT', 'OTHER')
        and convert_tz(oh.order_date, '+00:00', '+09:00') >= ${`${startDate} 00:00:00`}
        and convert_tz(oh.order_date, '+00:00', '+09:00') < date_add(${`${endDate} 00:00:00`}, interval 1 day)
      group by order_day, position.category_id, category.name
      order by order_day asc, position.category_id asc
    `),
    db.execute(sql`
      select
        date_format(convert_tz(oh.order_date, '+00:00', '+09:00'), '%Y-%m-%d') as order_day,
        count(distinct oh.id) as order_count
      from dandorak_order_header oh
      inner join dandorak_order_detail od on od.header_id = oh.id
      inner join dandorak_item item on item.id = od.item_id
      where oh.cancel_yn = 0
        and item.item_type in ('PRODUCT', 'OTHER')
        and convert_tz(oh.order_date, '+00:00', '+09:00') >= ${`${startDate} 00:00:00`}
        and convert_tz(oh.order_date, '+00:00', '+09:00') < date_add(${`${endDate} 00:00:00`}, interval 1 day)
      group by order_day
    `),
    fetchEmployeeSchedulesInRange(startDate, endDate)
  ]);
  const categories = rowsOf(categoryResult).map((row) => ({
    id: Number(row.id),
    name: String(row.name ?? '이름 없음')
  }));
  const byDate = new Map();
  for (const row of rowsOf(aggregateResult)) {
    const date = String(row.order_day ?? '').slice(0, 10);
    if (!date) continue;
    const day = byDate.get(date) ?? {
      date,
      orderCount: 0,
      totalQuantity: 0,
      categories: {},
      workingEmployees: { kitchen: [], hall: [] }
    };
    const categoryName = String(row.category_name ?? '기타');
    const quantity = Number(row.total_quantity ?? 0);
    day.totalQuantity += quantity;
    day.categories[categoryName] = (day.categories[categoryName] ?? 0) + quantity;
    byDate.set(date, day);
    if (!categories.some((category) => category.name === categoryName))
      categories.push({ id: null, name: categoryName });
  }
  for (const row of rowsOf(summaryResult)) {
    const date = String(row.order_day ?? '').slice(0, 10);
    if (!date) continue;
    const day = byDate.get(date) ?? {
      date,
      orderCount: 0,
      totalQuantity: 0,
      categories: {},
      workingEmployees: { kitchen: [], hall: [] }
    };
    day.orderCount = Number(row.order_count ?? 0);
    byDate.set(date, day);
  }
  const start = new Date(`${startDate}T00:00:00Z`);
  const end = new Date(`${endDate}T00:00:00Z`);
  for (const cursor = start; cursor <= end; cursor.setUTCDate(cursor.getUTCDate() + 1)) {
    const date = cursor.toISOString().slice(0, 10);
    const day = byDate.get(date) ?? {
      date,
      orderCount: 0,
      totalQuantity: 0,
      categories: {},
      workingEmployees: { kitchen: [], hall: [] }
    };
    day.workingEmployees = {
      kitchen: employees
        .filter((employee) => employee.roles[date] === 2)
        .map((employee) => ({ id: employee.employee_id, name: employee.name })),
      hall: employees
        .filter((employee) => employee.roles[date] === 4)
        .map((employee) => ({ id: employee.employee_id, name: employee.name }))
    };
    byDate.set(date, day);
  }
  return { categories, days: [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date)) };
}
const buildMonthlyStatusNotifications = (rows, today) => {
  return buildOrderNotificationDisplays(rows, today);
};
async function fetchPendingOrderNotifications(now = new Date()) {
  const { today, tomorrow } = getKstTodayTomorrow(now);
  const result = await db.execute(sql`
    select
      oh.id as order_id,
      date_format(convert_tz(oh.order_date, '+00:00', '+09:00'), '%Y-%m-%d') as order_day,
      oh.title,
      oh.notify_type,
      date_format(oh.updated_at, '%Y-%m-%d %H:%i:%s') as notification_version,
      od.id as detail_id,
      od.menu_name,
      od.quantity,
      item.item_type
    from dandorak_order_header oh
    left join dandorak_order_detail od on od.header_id = oh.id
    left join dandorak_item item on item.id = od.item_id
    where oh.notify_status = ${ORDER_NOTIFY_STATUS.REQUIRED}
      and date_format(convert_tz(oh.order_date, '+00:00', '+09:00'), '%Y-%m-%d') in (${today}, ${tomorrow})
    order by oh.order_date asc, oh.id asc, od.id asc
  `);
  return buildMonthlyStatusNotifications(rowsOf(result), today);
}

export { buildMonthlyStatusNotifications, fetchMonthlyStatus, fetchPendingOrderNotifications };
