import { withPickupKeymapItem } from './order-keymap-services.js';
import { PICKUP_CHECKLIST_ID } from './customer-service-charges.js';
import { sql, asc, desc, eq, and, inArray } from 'drizzle-orm';
import {
  orderHistoryWhere,
  orderHistorySelection,
  orderHistoryOrderBy,
  orderActivityAt,
  orderHistoryPagination
} from './order-history-query.js';
import { parseIncludedItemIds } from './included-item-set.js';
import {
  dandorakChecklist,
  dandorakOrderDetail,
  dandorakItem,
  dandorakOrderHeader,
  dandorakSender,
  dandorakCategory,
  dandorakItemClient,
  dandorakItemPosition,
  dandorakQuoteHeader,
  dandorakQuoteDetail,
  dandorakClient
} from './schema.js';
import { db } from './context.js';

async function fetchOrderSummaries({ date, phone }) {
  const dateFilter = sql`
    date(convert_tz(${dandorakOrderHeader.orderDate}, '+00:00', '+09:00')) = ${date}
  `;
  const whereClause = phone
    ? and(dateFilter, eq(dandorakOrderHeader.phone, phone), eq(dandorakOrderHeader.cancelYn, 0))
    : and(dateFilter, eq(dandorakOrderHeader.cancelYn, 0));
  const rows = await db
    .select({
      pickupReadyAt: sql`date_format(${dandorakOrderHeader.pickupReadyAt}, '%Y-%m-%dT%H:%i')`,
      pickupScheduleType: dandorakOrderHeader.pickupScheduleType,
      remarks: dandorakOrderHeader.remarks,
      id: dandorakOrderHeader.id,
      orderTime: sql`time(convert_tz(${dandorakOrderHeader.orderDate}, '+00:00', '+09:00'))`,
      departTime: dandorakOrderHeader.departTime,
      title: dandorakOrderHeader.title,
      senderName: dandorakSender.name,
      senderPhone: dandorakSender.phone,
      phone: dandorakOrderHeader.phone,
      receiverPhone: dandorakOrderHeader.receiverPhone,
      totalQuantity: sql`coalesce((
        select sum(order_detail.quantity)
        from dandorak_order_detail order_detail
        inner join dandorak_item item on item.id = order_detail.item_id
        where order_detail.header_id = ${dandorakOrderHeader.id}
          and item.item_type = 'PRODUCT'
      ), 0)`,
      totalAmount: sql`coalesce((
        select sum(quote_detail.line_amount)
        from dandorak_quote_header quote_header
        inner join dandorak_quote_detail quote_detail on quote_detail.quote_header_id = quote_header.id
        where quote_header.order_header_id = ${dandorakOrderHeader.id}
      ), 0)`,
      paymentMethod: sql`(
        select payment.payment_method
        from order_payment_request payment
        where payment.order_id = ${dandorakOrderHeader.id}
        order by payment.id desc
        limit 1
      )`
    })
    .from(dandorakOrderHeader)
    .leftJoin(dandorakSender, eq(dandorakOrderHeader.sender, dandorakSender.id))
    .where(whereClause);
  return rows.map(({ remarks, ...row }) => ({
    ...row,
    pickupRequired: parseRemarksPayload(remarks).checklistIds.includes(PICKUP_CHECKLIST_ID),
    totalQuantity: Number(row.totalQuantity ?? 0),
    totalAmount: Number(row.totalAmount ?? 0),
    paymentMethod: row.paymentMethod ?? null
  }));
}
async function fetchRecentOrderSummaries(limit = 10, phone, offset = 0) {
  const safeLimit = Number.isFinite(limit) ? Math.min(Math.max(Math.trunc(limit), 1), 50) : 10;
  const safeOffset = Number.isFinite(offset) ? Math.max(Math.trunc(offset), 0) : 0;
  const phoneDigits = phone?.replace(/\D/g, '') ?? '';
  const whereClause = phoneDigits
    ? and(
        eq(dandorakOrderHeader.cancelYn, 0),
        sql`replace(${dandorakOrderHeader.phone}, '-', '') = ${phoneDigits}`
      )
    : eq(dandorakOrderHeader.cancelYn, 0);
  const query = db
    .select(orderHistorySelection)
    .from(dandorakOrderHeader)
    .where(whereClause)
    .orderBy(desc(orderActivityAt), desc(dandorakOrderHeader.id))
    .limit(safeLimit)
    .offset(safeOffset);
  return query;
}
async function fetchOrderHistoryPage({
  search = '',
  sort = 'activity',
  phone,
  customerOrderId,
  customerPhone,
  limit = 10,
  offset = 0
}) {
  const pagination = orderHistoryPagination(limit, offset);
  const where = orderHistoryWhere(search, phone, customerOrderId, customerPhone);
  const [orders, counts] = await Promise.all([
    db
      .select(orderHistorySelection)
      .from(dandorakOrderHeader)
      .where(where)
      .orderBy(
        ...orderHistoryOrderBy(
          search.trim() || customerPhone?.replace(/\D/g, '') || customerOrderId != null ? 'order_date' : sort
        )
      )
      .limit(pagination.limit)
      .offset(pagination.offset),
    db
      .select({ total: sql`count(*)` })
      .from(dandorakOrderHeader)
      .where(where)
  ]);
  const total = Number(counts[0]?.total ?? 0);
  return { orders, total, hasMore: pagination.offset + orders.length < total };
}
async function fetchCustomerRecentOrders({ phone, sort, limit, offset }) {
  const phoneDigits = phone.replace(/\D/g, '');
  const safeLimit = Math.min(Math.max(Math.trunc(limit), 1), 5);
  const safeOffset = Math.max(Math.trunc(offset), 0);
  const totalAmount = sql`coalesce(sum(${dandorakOrderDetail.quantity} * coalesce(${dandorakOrderDetail.unitPrice}, ${dandorakItem.price})), 0)`;
  const totalQuantity = sql`coalesce(sum(case
    when ${dandorakItem.itemType} = 'SERVICE' then 0
    else greatest(coalesce(${dandorakOrderDetail.quantity}, 0), 0)
  end), 0)`;
  const orderDateValue = dandorakOrderHeader.orderDate;
  const kstOrderDate = sql`date(convert_tz(${dandorakOrderHeader.orderDate}, '+00:00', '+09:00'))`;
  const kstToday = sql`date(convert_tz(utc_timestamp(), '+00:00', '+09:00'))`;
  const todayPriority = sql`case when ${kstOrderDate} = ${kstToday} then 0 else 1 end`;
  const orderBy = (() => {
    switch (sort) {
      case 'date_asc':
        return [asc(todayPriority), asc(orderDateValue), asc(dandorakOrderHeader.id)];
      case 'amount_asc':
        return [asc(todayPriority), asc(totalAmount), desc(orderDateValue), desc(dandorakOrderHeader.id)];
      case 'amount_desc':
        return [asc(todayPriority), desc(totalAmount), desc(orderDateValue), desc(dandorakOrderHeader.id)];
      case 'date_desc':
      default:
        return [asc(todayPriority), desc(orderDateValue), desc(dandorakOrderHeader.id)];
    }
  })();
  const rows = await db
    .select({
      id: dandorakOrderHeader.id,
      orderDate: sql`date_format(convert_tz(${dandorakOrderHeader.orderDate}, '+00:00', '+09:00'), '%Y-%m-%d')`,
      orderTime: sql`date_format(convert_tz(${dandorakOrderHeader.orderDate}, '+00:00', '+09:00'), '%H:%i')`,
      phone: dandorakOrderHeader.phone,
      title: dandorakOrderHeader.title,
      totalQuantity,
      totalAmount,
      isToday: sql`case when ${kstOrderDate} = ${kstToday} then 1 else 0 end`,
      senderPhone: dandorakSender.phone
    })
    .from(dandorakOrderHeader)
    .leftJoin(dandorakOrderDetail, eq(dandorakOrderDetail.headerId, dandorakOrderHeader.id))
    .leftJoin(dandorakItem, eq(dandorakOrderDetail.itemId, dandorakItem.id))
    .leftJoin(dandorakSender, eq(dandorakOrderHeader.sender, dandorakSender.id))
    .where(
      and(
        eq(dandorakOrderHeader.cancelYn, 0),
        sql`replace(${dandorakOrderHeader.phone}, '-', '') = ${phoneDigits}`
      )
    )
    .groupBy(
      dandorakOrderHeader.id,
      dandorakOrderHeader.orderDate,
      dandorakOrderHeader.phone,
      dandorakOrderHeader.title,
      dandorakSender.phone
    )
    .orderBy(...orderBy)
    .limit(safeLimit)
    .offset(safeOffset);
  return rows.map((row) => ({
    id: row.id,
    orderDate: row.orderDate,
    orderTime: row.orderTime,
    phone: row.phone,
    title: row.title,
    totalQuantity: Number(row.totalQuantity ?? 0),
    totalAmount: Number(row.totalAmount ?? 0),
    isToday: Number(row.isToday ?? 0) === 1,
    senderPhone: row.senderPhone ?? null
  }));
}
const normalizeChecklistIds = (rawChecklist) => {
  if (!Array.isArray(rawChecklist)) {
    return [];
  }
  return rawChecklist
    .map((value) => {
      if (typeof value === 'number') {
        return Number.isFinite(value) ? Math.trunc(value) : null;
      }
      if (typeof value === 'string' && value.trim().length > 0) {
        const parsed = Number(value);
        return Number.isFinite(parsed) ? Math.trunc(parsed) : null;
      }
      return null;
    })
    .filter((value) => value !== null);
};
const parseRemarksPayload = (raw) => {
  if (!raw) {
    return { remarksText: null, checklistIds: [], hasChecklist: false };
  }
  try {
    const parsed = JSON.parse(raw);
    const hasChecklist = Object.prototype.hasOwnProperty.call(parsed, 'checklist');
    return {
      remarksText: parsed.remarks ?? null,
      checklistIds: normalizeChecklistIds(parsed.checklist),
      hasChecklist
    };
  } catch {
    return { remarksText: raw, checklistIds: [], hasChecklist: false };
  }
};
const toKstDateSql = (value) => sql`date(convert_tz(${value}, '+00:00', '+09:00'))`;
const toKstMonthSql = (value) => sql`date_format(${toKstDateSql(value)}, '%Y%m')`;
const orderDetailEffectiveUnitPriceSql = () =>
  sql`coalesce(${dandorakOrderDetail.unitPrice}, ${dandorakItem.price})`;
async function fetchCategories(executor = db) {
  return executor
    .select({
      id: dandorakCategory.id,
      name: dandorakCategory.name
    })
    .from(dandorakCategory)
    .orderBy(dandorakCategory.id);
}
const parseOrderMenuIdSet = (raw) => {
  if (raw == null) return null;
  try {
    const parsed = Array.isArray(raw) ? raw : JSON.parse(String(raw).trim());
    if (!Array.isArray(parsed)) return null;
    return new Set(
      parsed
        .map(Number)
        .filter((value) => Number.isFinite(value) && value > 0)
        .map(Math.trunc)
    );
  } catch {
    return null;
  }
};
const fetchOrderMenuClientAccess = async (phone, executor = db) => {
  const phoneDigits = phone?.replace(/\D/g, '') ?? '';
  if (phoneDigits.length < 9) return null;
  const query = executor
    .select({ categorySet: dandorakClient.categorySet, itemSet: dandorakClient.itemSet })
    .from(dandorakClient)
    .where(
      sql`replace(replace(replace(${dandorakClient.phone}, '-', ''), ' ', ''), '.', '') = ${phoneDigits}`
    )
    .limit(1);
  const [client] = await query;
  if (!client) return null;
  return {
    categoryIds: parseOrderMenuIdSet(client.categorySet),
    itemClientIds: parseOrderMenuIdSet(client.itemSet)
  };
};
async function fetchOrderMenuCategories(phone, executor = db) {
  const access = await fetchOrderMenuClientAccess(phone, executor);
  if (!access) return fetchCategories(executor);
  if (access.categoryIds) {
    if (!access.categoryIds.size) return [];
    return executor
      .select({ id: dandorakCategory.id, name: dandorakCategory.name })
      .from(dandorakCategory)
      .where(inArray(dandorakCategory.id, [...access.categoryIds]))
      .orderBy(dandorakCategory.id);
  }
  if (!access.itemClientIds?.size) return [];
  const rows = await executor
    .select({ id: dandorakCategory.id, name: dandorakCategory.name })
    .from(dandorakItemClient)
    .innerJoin(dandorakItem, eq(dandorakItemClient.itemIdDandorak, dandorakItem.id))
    .innerJoin(dandorakItemPosition, eq(dandorakItemPosition.itemId, dandorakItem.id))
    .innerJoin(dandorakCategory, eq(dandorakItemPosition.categoryId, dandorakCategory.id))
    .where(inArray(dandorakItemClient.id, [...access.itemClientIds]))
    .orderBy(dandorakCategory.id);
  return Array.from(new Map(rows.map((row) => [row.id, row])).values());
}
async function fetchKeymapItems(categoryId, phone, executor = db) {
  const access = await fetchOrderMenuClientAccess(phone, executor);
  if (access?.categoryIds && !access.categoryIds.has(categoryId)) return [];
  if (access && !access.categoryIds && !access.itemClientIds?.size) return [];
  const includePickup = async (source) => {
    const items = source.map((item) => ({ ...item, categoryId }));
    if (categoryId !== 10 && !items.some((item) => item.itemId === 119)) return items;
    const [pickup] = await executor
      .select({
        itemId: dandorakItem.id,
        name: dandorakItem.name,
        longName: dandorakItem.longName,
        price: dandorakItem.price,
        itemType: dandorakItem.itemType
      })
      .from(dandorakItem)
      .where(eq(dandorakItem.id, 91))
      .limit(1);
    const canonical = pickup
      ? items.map((item) => (item.itemId === 91 ? { ...item, ...pickup, categoryId } : item))
      : items;
    return pickup ? withPickupKeymapItem(canonical, { ...pickup, categoryId, seq: null }) : items;
  };
  if (access?.itemClientIds) {
    return includePickup(
      await executor
        .select({
          itemId: dandorakItem.id,
          categoryId: dandorakItemPosition.categoryId,
          seq: dandorakItemPosition.seq,
          name: dandorakItemClient.nameItemClient,
          longName: dandorakItem.longName,
          price: dandorakItem.price,
          itemType: dandorakItem.itemType
        })
        .from(dandorakItemClient)
        .innerJoin(dandorakItem, eq(dandorakItemClient.itemIdDandorak, dandorakItem.id))
        .innerJoin(dandorakItemPosition, eq(dandorakItemPosition.itemId, dandorakItem.id))
        .innerJoin(dandorakCategory, eq(dandorakItemPosition.categoryId, dandorakCategory.id))
        .where(
          and(
            eq(dandorakItemPosition.categoryId, categoryId),
            inArray(dandorakItemClient.id, [...access.itemClientIds])
          )
        )
        .orderBy(dandorakItemPosition.seq)
    );
  }
  return includePickup(
    await executor
      .select({
        itemId: dandorakItem.id,
        categoryId: dandorakItemPosition.categoryId,
        seq: dandorakItemPosition.seq,
        name: dandorakItem.name,
        longName: dandorakItem.longName,
        price: dandorakItem.price,
        itemType: dandorakItem.itemType
      })
      .from(dandorakItemPosition)
      .innerJoin(dandorakCategory, eq(dandorakItemPosition.categoryId, dandorakCategory.id))
      .innerJoin(dandorakItem, eq(dandorakItemPosition.itemId, dandorakItem.id))
      .where(eq(dandorakItemPosition.categoryId, categoryId))
      .orderBy(dandorakItemPosition.seq)
  );
}
async function fetchChecklist() {
  return db
    .select({
      id: dandorakChecklist.id,
      name: dandorakChecklist.name
    })
    .from(dandorakChecklist)
    .orderBy(dandorakChecklist.id);
}
async function fetchSenders() {
  return db
    .select({
      id: dandorakSender.id,
      name: dandorakSender.name
    })
    .from(dandorakSender)
    .orderBy(dandorakSender.id);
}
async function fetchDeliveryOrders(date) {
  const dateFilter = sql`
    date(convert_tz(${dandorakOrderHeader.orderDate}, '+00:00', '+09:00')) = ${date}
  `;
  const rows = await db
    .select({
      id: dandorakOrderHeader.id,
      completeFlag: dandorakOrderHeader.completeFlag,
      idx: dandorakOrderHeader.idx,
      title: dandorakOrderHeader.title,
      district: dandorakOrderHeader.district,
      sender: dandorakOrderHeader.sender,
      productCount: dandorakOrderHeader.productCount,
      departTime: dandorakOrderHeader.departTime,
      orderTime: sql`date_format(convert_tz(${dandorakOrderHeader.orderDate}, '+00:00', '+09:00'), '%H%i')`,
      receiver: dandorakOrderHeader.receiver,
      remarks: dandorakOrderHeader.remarks
    })
    .from(dandorakOrderHeader)
    .where(and(dateFilter, eq(dandorakOrderHeader.cancelYn, 0)))
    .orderBy(
      sql`${dandorakOrderHeader.idx} is null`,
      dandorakOrderHeader.idx,
      sql`${dandorakOrderHeader.departTime} is null`,
      dandorakOrderHeader.departTime,
      sql`date_format(convert_tz(${dandorakOrderHeader.orderDate}, '+00:00', '+09:00'), '%H%i')`
    );
  const parsed = rows.map((row) => ({
    ...row,
    ...parseRemarksPayload(row.remarks)
  }));
  const checklistIdSet = new Set();
  parsed.forEach((row) => {
    row.checklistIds.forEach((id) => checklistIdSet.add(id));
  });
  const checklistNameById = new Map();
  const checklistIdList = [...checklistIdSet];
  if (checklistIdList.length) {
    const checklistRows = await db
      .select({ id: dandorakChecklist.id, name: dandorakChecklist.name })
      .from(dandorakChecklist)
      .where(sql`${dandorakChecklist.id} in (${sql.join(checklistIdList, sql`,`)})`);
    checklistRows.forEach((row) => {
      checklistNameById.set(row.id, row.name);
    });
  }
  return parsed.map((row) => ({
    id: row.id,
    completeFlag: row.completeFlag,
    idx: row.idx,
    title: row.title,
    district: row.district,
    sender: row.sender,
    productCount: row.productCount,
    departTime: row.departTime,
    orderTime: row.orderTime,
    receiver: row.receiver,
    remarksText: row.remarksText,
    checklistIds: row.checklistIds,
    checklist: row.checklistIds.map((id) => checklistNameById.get(id)).filter((name) => Boolean(name))
  }));
}
async function fetchDeliveryMapOrders(date) {
  const dateFilter = sql`
    date(convert_tz(${dandorakOrderHeader.orderDate}, '+00:00', '+09:00')) = ${date}
  `;
  return db
    .select({
      headerId: dandorakOrderHeader.id,
      orderId: dandorakOrderHeader.idx,
      businessName: dandorakOrderHeader.title,
      district: dandorakOrderHeader.district,
      address: dandorakOrderHeader.address,
      roadAddress: dandorakOrderHeader.roadaddress,
      qty: sql`coalesce(sum(${dandorakOrderDetail.quantity}), 0)`,
      orderTime: sql`date_format(convert_tz(${dandorakOrderHeader.orderDate}, '+00:00', '+09:00'), '%H%i')`,
      departTime: dandorakOrderHeader.departTime,
      senderId: dandorakOrderHeader.sender,
      sender: dandorakSender.name,
      lat: dandorakOrderHeader.latitude,
      lng: dandorakOrderHeader.longitude
    })
    .from(dandorakOrderHeader)
    .leftJoin(dandorakOrderDetail, eq(dandorakOrderHeader.id, dandorakOrderDetail.headerId))
    .leftJoin(dandorakSender, eq(dandorakOrderHeader.sender, dandorakSender.id))
    .where(and(dateFilter, eq(dandorakOrderHeader.cancelYn, 0)))
    .groupBy(
      dandorakOrderHeader.id,
      dandorakOrderHeader.idx,
      dandorakOrderHeader.title,
      dandorakOrderHeader.district,
      dandorakOrderHeader.address,
      dandorakOrderHeader.roadaddress,
      dandorakOrderHeader.orderDate,
      dandorakOrderHeader.departTime,
      dandorakOrderHeader.sender,
      dandorakSender.name,
      dandorakOrderHeader.latitude,
      dandorakOrderHeader.longitude
    )
    .orderBy(
      dandorakOrderHeader.idx,
      dandorakOrderHeader.departTime,
      sql`date_format(convert_tz(${dandorakOrderHeader.orderDate}, '+00:00', '+09:00'), '%H%i')`
    );
}
async function fetchKitchenCategorySummary(date) {
  const dateToken = date.replace(/\D/g, '').slice(0, 8);
  if (dateToken.length !== 8) {
    return [];
  }
  const result = await db.execute(sql`
    select
      case
        when ${dandorakItemPosition.categoryId} = 7 and ${dandorakItem.id} = 61 then '보양특대'
        when ${dandorakItemPosition.categoryId} = 7 and ${dandorakItem.id} in (62, 63, 64) then '보양대'
        when ${dandorakItemPosition.categoryId} = 7 and ${dandorakItem.id} between 65 and 75 then '보양소'
        when ${dandorakItemPosition.categoryId} = 2 then '단도락'
        when ${dandorakItemPosition.categoryId} = 3 then '가성비'
        when ${dandorakItemPosition.categoryId} = 5 then '정찬'
        when ${dandorakItemPosition.categoryId} = 1 then '한상'
        when ${dandorakItemPosition.categoryId} = 6 then '프리미엄'
        when ${dandorakItemPosition.categoryId} = 4 then '한그릇'
        when ${dandorakItemPosition.categoryId} = 8 then '푸드박스'
        when ${dandorakItemPosition.categoryId} = 9 then '슬림'
        else null
      end as category_label,
      sum(${dandorakOrderDetail.quantity}) as quantity
    from ${dandorakOrderHeader}
      inner join ${dandorakOrderDetail}
        on ${dandorakOrderHeader.id} = ${dandorakOrderDetail.headerId}
      inner join ${dandorakItem}
        on ${dandorakOrderDetail.itemId} = ${dandorakItem.id}
      inner join ${dandorakItemPosition}
        on ${dandorakItem.id} = ${dandorakItemPosition.itemId}
    where date(convert_tz(${dandorakOrderHeader.orderDate}, '+00:00', '+09:00')) = str_to_date(${dateToken}, '%Y%m%d')
      and ${dandorakOrderHeader.cancelYn} = 0
      and lower(dandorak_item.item_type) in ('product', 'other')
      and ${dandorakItemPosition.categoryId} >= 1
      and ${dandorakItemPosition.categoryId} <= 9
    group by category_label
    having category_label is not null
    order by
      case category_label
        when '단도락' then 1
        when '가성비' then 2
        when '정찬' then 3
        when '한상' then 4
        when '프리미엄' then 5
        when '보양소' then 6
        when '보양대' then 7
        when '보양특대' then 8
        when '한그릇' then 9
        when '푸드박스' then 10
        when '슬림' then 11
        else 99
      end
  `);
  const rawRows = (() => {
    if (Array.isArray(result)) {
      const [first] = result;
      if (Array.isArray(first)) {
        return first;
      }
      return result;
    }
    const withRows = result;
    return Array.isArray(withRows.rows) ? withRows.rows : [];
  })();
  return rawRows
    .map((row) => {
      const source = row;
      const label = source.category_label ?? source.categoryLabel ?? source.categorylabel ?? '';
      return {
        categoryLabel: String(label).trim(),
        quantity: Number(source.quantity ?? 0)
      };
    })
    .filter((row) => row.categoryLabel.length > 0);
}
async function fetchKitchenOrders(date) {
  const dateFilter = sql`
    date(convert_tz(${dandorakOrderHeader.orderDate}, '+00:00', '+09:00')) = ${date}
  `;
  const rows = await db
    .select({
      pickupReadyAt: sql`date_format(${dandorakOrderHeader.pickupReadyAt}, '%Y-%m-%dT%H:%i')`,
      pickupScheduleType: dandorakOrderHeader.pickupScheduleType,
      headerId: dandorakOrderHeader.id,
      idx: dandorakOrderHeader.idx,
      orderDate: sql`date_format(convert_tz(${dandorakOrderHeader.orderDate}, '+00:00', '+09:00'), '%Y-%m-%d %H:%i:%s')`,
      completeFlag: dandorakOrderHeader.completeFlag,
      productCount: dandorakOrderHeader.productCount,
      departTime: dandorakOrderHeader.departTime,
      phone: dandorakOrderHeader.phone,
      title: dandorakOrderHeader.title,
      isOnsiteCardPayment: sql`exists (
        select 1
        from order_payment_request
        where order_payment_request.order_id = ${dandorakOrderHeader.id}
          and order_payment_request.payment_method = 'CARD_ONSITE'
      )`,
      paymentMethod: sql`(
        select order_payment_request.payment_method
        from order_payment_request
        where order_payment_request.order_id = ${dandorakOrderHeader.id}
        order by order_payment_request.id desc
        limit 1
      )`,
      roadaddress: dandorakOrderHeader.roadaddress,
      address: dandorakOrderHeader.address,
      detailedaddress: dandorakOrderHeader.detailedaddress,
      receiver: dandorakOrderHeader.receiver,
      remarks: dandorakOrderHeader.remarks,
      sender: dandorakSender.name,
      senderId: dandorakOrderHeader.sender,
      menuName: dandorakOrderDetail.menuName,
      name: dandorakItem.name,
      longName: dandorakItem.longName,
      quantity: dandorakOrderDetail.quantity,
      itemId: dandorakItem.id,
      includedItemSet: dandorakItem.includedItemSet,
      itemType: sql`dandorak_item.item_type`
    })
    .from(dandorakOrderHeader)
    .leftJoin(dandorakSender, eq(dandorakOrderHeader.sender, dandorakSender.id))
    .innerJoin(dandorakOrderDetail, eq(dandorakOrderHeader.id, dandorakOrderDetail.headerId))
    .innerJoin(dandorakItem, eq(dandorakOrderDetail.itemId, dandorakItem.id))
    .where(
      and(
        dateFilter,
        eq(dandorakOrderHeader.cancelYn, 0),
        sql`coalesce(lower(dandorak_item.item_type), '') <> 'service'`
      )
    )
    .orderBy(dandorakOrderHeader.idx, dandorakOrderHeader.id, dandorakOrderDetail.id);
  const parsed = rows.map((row) => ({
    ...row,
    ...parseRemarksPayload(row.remarks)
  }));
  const checklistIdSet = new Set();
  parsed.forEach((row) => {
    row.checklistIds.forEach((id) => checklistIdSet.add(id));
  });
  const checklistIdList = [...checklistIdSet];
  const checklistNameById = new Map();
  if (checklistIdList.length) {
    const checklistRows = await db
      .select({ id: dandorakChecklist.id, name: dandorakChecklist.name })
      .from(dandorakChecklist)
      .where(sql`${dandorakChecklist.id} in (${sql.join(checklistIdList, sql`,`)})`);
    checklistRows.forEach((row) => {
      checklistNameById.set(row.id, row.name);
    });
  }
  return parsed.map((row) => ({
    headerId: row.headerId,
    idx: row.idx,
    pickupRequired: row.checklistIds.includes(PICKUP_CHECKLIST_ID),
    pickupReadyAt: row.pickupReadyAt,
    pickupScheduleType: row.pickupScheduleType,
    orderDate: row.orderDate,
    completeFlag: row.completeFlag,
    productCount: row.productCount,
    departTime: row.departTime,
    phone: row.phone,
    title: row.title,
    isOnsiteCardPayment: Boolean(row.isOnsiteCardPayment),
    paymentMethod: row.paymentMethod ?? null,
    roadaddress: row.roadaddress,
    address: row.address,
    detailedaddress: row.detailedaddress,
    receiver: row.receiver,
    sender: row.sender,
    senderId: row.senderId,
    menuName: row.menuName,
    name: row.name,
    longName: row.longName,
    quantity: row.quantity,
    fruitQuantity:
      row.itemId === 100 || parseIncludedItemIds(row.includedItemSet).includes(100)
        ? Number(row.quantity ?? 0)
        : 0,
    itemType: row.itemType,
    remarksText: row.remarksText ?? null,
    checklist: row.checklistIds.map((id) => checklistNameById.get(id)).filter((name) => Boolean(name)),
    checklistItems: row.checklistIds
      .map((id) => ({ id, name: checklistNameById.get(id) }))
      .filter((item) => Boolean(item.name)),
    hasChecklist: row.hasChecklist
  }));
}
async function fetchOrderQuoteDetailTotals(orderIds) {
  if (!orderIds.length) return new Map();
  const rows = await db
    .select({
      orderId: dandorakQuoteHeader.orderHeaderId,
      totalAmount: sql`coalesce(sum(${dandorakQuoteDetail.lineAmount}), 0)`
    })
    .from(dandorakQuoteHeader)
    .leftJoin(dandorakQuoteDetail, eq(dandorakQuoteDetail.quoteHeaderId, dandorakQuoteHeader.id))
    .where(inArray(dandorakQuoteHeader.orderHeaderId, orderIds))
    .groupBy(dandorakQuoteHeader.orderHeaderId);
  return new Map(rows.map((row) => [Number(row.orderId), Number(row.totalAmount ?? 0)]));
}
const settlementItemType = sql`coalesce(${dandorakItem.itemType}, 'OTHER')`;
const settlementItemName = sql`coalesce(nullif(trim(${dandorakOrderDetail.menuName}), ''), ${dandorakItem.name}, '미상')`;
const settlementCategories = () =>
  db
    .select({
      itemId: dandorakItemPosition.itemId,
      categoryId: sql`min(${dandorakCategory.id})`.as('category_id')
    })
    .from(dandorakItemPosition)
    .innerJoin(dandorakCategory, eq(dandorakItemPosition.categoryId, dandorakCategory.id))
    .groupBy(dandorakItemPosition.itemId)
    .as('settlement_categories');
const buildSettlementItemTypeCondition = (itemTypes) => {
  if (itemTypes.length === 0) {
    return sql`1 = 0`;
  }
  return sql`${settlementItemType} in (${sql.join(itemTypes, sql`, `)})`;
};
async function fetchDailySales({ startDate, endDate, itemTypes = ['PRODUCT', 'GOODS', 'SERVICE', 'OTHER'] }) {
  const kstDate = toKstDateSql(dandorakOrderHeader.orderDate);
  const dateRange = sql`${kstDate} >= ${startDate} and ${kstDate} <= ${endDate} and ${dandorakOrderHeader.cancelYn} = 0 and ${buildSettlementItemTypeCondition(itemTypes)}`;
  return db
    .select({
      saleDate: sql`${kstDate}`,
      qty: sql`sum(${dandorakOrderDetail.quantity})`,
      saleAmt: sql`sum(${orderDetailEffectiveUnitPriceSql()} * ${dandorakOrderDetail.quantity})`
    })
    .from(dandorakOrderHeader)
    .innerJoin(dandorakOrderDetail, eq(dandorakOrderHeader.id, dandorakOrderDetail.headerId))
    .leftJoin(dandorakItem, eq(dandorakOrderDetail.itemId, dandorakItem.id))
    .where(dateRange)
    .groupBy(kstDate)
    .orderBy(kstDate);
}
async function fetchDailyItemTypeSales({
  startDate,
  endDate,
  itemTypes = ['PRODUCT', 'GOODS', 'SERVICE', 'OTHER']
}) {
  const kstDate = toKstDateSql(dandorakOrderHeader.orderDate);
  const dateRange = sql`${kstDate} >= ${startDate} and ${kstDate} <= ${endDate} and ${dandorakOrderHeader.cancelYn} = 0 and ${buildSettlementItemTypeCondition(itemTypes)}`;
  const itemType = settlementItemType;
  const effectiveUnitPrice = orderDetailEffectiveUnitPriceSql();
  return db
    .select({
      saleDate: sql`${kstDate}`,
      itemType,
      qty: sql`sum(${dandorakOrderDetail.quantity})`,
      saleAmt: sql`sum(${effectiveUnitPrice} * ${dandorakOrderDetail.quantity})`
    })
    .from(dandorakOrderHeader)
    .innerJoin(dandorakOrderDetail, eq(dandorakOrderHeader.id, dandorakOrderDetail.headerId))
    .leftJoin(dandorakItem, eq(dandorakOrderDetail.itemId, dandorakItem.id))
    .where(dateRange)
    .groupBy(kstDate, itemType)
    .orderBy(kstDate, itemType);
}
async function fetchDailyItemSales({
  startDate,
  endDate,
  itemTypes = ['PRODUCT', 'GOODS', 'SERVICE', 'OTHER']
}) {
  const kstDate = toKstDateSql(dandorakOrderHeader.orderDate);
  const dateRange = sql`${kstDate} >= ${startDate} and ${kstDate} <= ${endDate} and ${dandorakOrderHeader.cancelYn} = 0 and ${buildSettlementItemTypeCondition(itemTypes)}`;
  const effectiveUnitPrice = orderDetailEffectiveUnitPriceSql();
  return db
    .select({
      saleDate: sql`${kstDate}`,
      itemId: dandorakOrderDetail.itemId,
      name: settlementItemName,
      price: effectiveUnitPrice,
      qty: sql`sum(${dandorakOrderDetail.quantity})`,
      saleAmt: sql`sum(${effectiveUnitPrice} * ${dandorakOrderDetail.quantity})`
    })
    .from(dandorakOrderHeader)
    .innerJoin(dandorakOrderDetail, eq(dandorakOrderHeader.id, dandorakOrderDetail.headerId))
    .leftJoin(dandorakItem, eq(dandorakOrderDetail.itemId, dandorakItem.id))
    .where(dateRange)
    .groupBy(kstDate, dandorakOrderDetail.itemId, settlementItemName, effectiveUnitPrice)
    .orderBy(kstDate, dandorakOrderDetail.itemId);
}
async function fetchDailyCategorySales({
  startDate,
  endDate,
  itemTypes = ['PRODUCT', 'GOODS', 'SERVICE', 'OTHER']
}) {
  const kstDate = toKstDateSql(dandorakOrderHeader.orderDate);
  const dateRange = sql`${kstDate} >= ${startDate} and ${kstDate} <= ${endDate} and ${dandorakOrderHeader.cancelYn} = 0 and ${buildSettlementItemTypeCondition(itemTypes)}`;
  const categories = settlementCategories();
  const effectiveUnitPrice = orderDetailEffectiveUnitPriceSql();
  return db
    .select({
      saleDate: sql`${kstDate}`,
      categoryId: sql`coalesce(${dandorakCategory.id}, 0)`,
      categoryName: sql`coalesce(${dandorakCategory.name}, '미분류')`,
      qty: sql`sum(${dandorakOrderDetail.quantity})`,
      saleAmt: sql`sum(${effectiveUnitPrice} * ${dandorakOrderDetail.quantity})`
    })
    .from(dandorakOrderHeader)
    .innerJoin(dandorakOrderDetail, eq(dandorakOrderHeader.id, dandorakOrderDetail.headerId))
    .leftJoin(dandorakItem, eq(dandorakOrderDetail.itemId, dandorakItem.id))
    .leftJoin(categories, eq(dandorakOrderDetail.itemId, categories.itemId))
    .leftJoin(dandorakCategory, eq(categories.categoryId, dandorakCategory.id))
    .where(dateRange)
    .groupBy(kstDate, dandorakCategory.id, dandorakCategory.name)
    .orderBy(kstDate, dandorakCategory.id);
}
async function fetchMonthlyItemSales({
  startMonth,
  endMonth,
  itemTypes = ['PRODUCT', 'GOODS', 'SERVICE', 'OTHER']
}) {
  const kstMonth = toKstMonthSql(dandorakOrderHeader.orderDate);
  const monthRange = sql`${kstMonth} >= ${startMonth} and ${kstMonth} <= ${endMonth} and ${dandorakOrderHeader.cancelYn} = 0 and ${buildSettlementItemTypeCondition(itemTypes)}`;
  const effectiveUnitPrice = orderDetailEffectiveUnitPriceSql();
  return db
    .select({
      saleMonth: sql`${kstMonth}`,
      itemId: dandorakOrderDetail.itemId,
      name: settlementItemName,
      price: effectiveUnitPrice,
      qty: sql`sum(${dandorakOrderDetail.quantity})`,
      saleAmt: sql`sum(${effectiveUnitPrice} * ${dandorakOrderDetail.quantity})`
    })
    .from(dandorakOrderHeader)
    .innerJoin(dandorakOrderDetail, eq(dandorakOrderHeader.id, dandorakOrderDetail.headerId))
    .leftJoin(dandorakItem, eq(dandorakOrderDetail.itemId, dandorakItem.id))
    .where(monthRange)
    .groupBy(kstMonth, dandorakOrderDetail.itemId, settlementItemName, effectiveUnitPrice)
    .orderBy(kstMonth, dandorakOrderDetail.itemId);
}
async function fetchMonthlyCategorySales({
  startMonth,
  endMonth,
  itemTypes = ['PRODUCT', 'GOODS', 'SERVICE', 'OTHER']
}) {
  const kstMonth = toKstMonthSql(dandorakOrderHeader.orderDate);
  const monthRange = sql`${kstMonth} >= ${startMonth} and ${kstMonth} <= ${endMonth} and ${dandorakOrderHeader.cancelYn} = 0 and ${buildSettlementItemTypeCondition(itemTypes)}`;
  const categories = settlementCategories();
  const effectiveUnitPrice = orderDetailEffectiveUnitPriceSql();
  return db
    .select({
      saleMonth: sql`${kstMonth}`,
      categoryId: sql`coalesce(${dandorakCategory.id}, 0)`,
      categoryName: sql`coalesce(${dandorakCategory.name}, '미분류')`,
      qty: sql`sum(${dandorakOrderDetail.quantity})`,
      saleAmt: sql`sum(${effectiveUnitPrice} * ${dandorakOrderDetail.quantity})`
    })
    .from(dandorakOrderHeader)
    .innerJoin(dandorakOrderDetail, eq(dandorakOrderHeader.id, dandorakOrderDetail.headerId))
    .leftJoin(dandorakItem, eq(dandorakOrderDetail.itemId, dandorakItem.id))
    .leftJoin(categories, eq(dandorakOrderDetail.itemId, categories.itemId))
    .leftJoin(dandorakCategory, eq(categories.categoryId, dandorakCategory.id))
    .where(monthRange)
    .groupBy(kstMonth, dandorakCategory.id, dandorakCategory.name)
    .orderBy(kstMonth, sql`sum(${effectiveUnitPrice} * ${dandorakOrderDetail.quantity}) desc`);
}
async function fetchOrderDetail(orderId) {
  const [header] = await db
    .select({
      pickupReadyAt: sql`date_format(${dandorakOrderHeader.pickupReadyAt}, '%Y-%m-%dT%H:%i')`,
      pickupScheduleType: dandorakOrderHeader.pickupScheduleType,
      id: dandorakOrderHeader.id,
      orderDateTime: sql`date_format(convert_tz(${dandorakOrderHeader.orderDate}, '+00:00', '+09:00'), '%Y-%m-%dT%H:%i')`,
      phone: dandorakOrderHeader.phone,
      receiverPhone: dandorakOrderHeader.receiverPhone,
      title: dandorakOrderHeader.title,
      roadaddress: dandorakOrderHeader.roadaddress,
      address: dandorakOrderHeader.address,
      province: dandorakOrderHeader.province,
      district: dandorakOrderHeader.district,
      latitude: dandorakOrderHeader.latitude,
      longitude: dandorakOrderHeader.longitude,
      orderDate: sql`date_format(convert_tz(${dandorakOrderHeader.orderDate}, '+00:00', '+09:00'), '%Y-%m-%d %H:%i')`,
      detailedaddress: dandorakOrderHeader.detailedaddress,
      remarks: dandorakOrderHeader.remarks,
      officePaymentYn: dandorakOrderHeader.officePaymentYn,
      channelNickname: dandorakOrderHeader.channelNickname,
      createdBy: dandorakOrderHeader.createdBy
    })
    .from(dandorakOrderHeader)
    .where(and(eq(dandorakOrderHeader.id, orderId), eq(dandorakOrderHeader.cancelYn, 0)))
    .limit(1);
  if (!header) {
    return {
      header: null,
      lines: [],
      checklist: [],
      checklistIds: [],
      remarksText: null,
      paymentRequest: null
    };
  }
  const effectiveUnitPrice = orderDetailEffectiveUnitPriceSql();
  const itemClientNameForDetail = sql`(
    select ${dandorakItemClient.nameItemClient}
    from ${dandorakItemClient}
    where ${dandorakItemClient.itemIdDandorak} = ${dandorakOrderDetail.itemId}
    order by ${dandorakItemClient.id} asc
    limit 1
  )`;
  const lines = await db
    .select({
      detailId: dandorakOrderDetail.id,
      itemId: dandorakOrderDetail.itemId,
      itemClientName: itemClientNameForDetail,
      name: dandorakItem.name,
      longName: dandorakItem.longName,
      itemType: sql`dandorak_item.item_type`,
      price: effectiveUnitPrice,
      quantity: dandorakOrderDetail.quantity,
      totalPrice: sql`(${effectiveUnitPrice} * ${dandorakOrderDetail.quantity})`
    })
    .from(dandorakOrderDetail)
    .innerJoin(dandorakItem, eq(dandorakOrderDetail.itemId, dandorakItem.id))
    .where(eq(dandorakOrderDetail.headerId, orderId))
    .orderBy(sql`${dandorakOrderDetail.id} asc`);
  const { remarksText, checklistIds } = parseRemarksPayload(header.remarks ?? null);
  let pickupFeeWaived = false,
    serviceChargesManual = false;
  try {
    const metadata = JSON.parse(header.remarks ?? 'null');
    pickupFeeWaived = metadata?.pickupFeeWaived === true;
    serviceChargesManual = metadata?.serviceChargesManual === true;
  } catch {}
  const checklistRows = checklistIds.length
    ? await db
        .select({ name: dandorakChecklist.name })
        .from(dandorakChecklist)
        .where(sql`${dandorakChecklist.id} in (${sql.join(checklistIds, sql`,`)})`)
    : [];
  const [paymentRows] = await db.execute(sql`
    select
      payment_method as paymentMethod,
      receipt_type as receiptType,
      cash_receipt_purpose as cashReceiptPurpose,
      receipt_identifier_type as receiptIdentifierType,
      receipt_identifier as receiptIdentifier,
      card_expiry_month as cardExpiryMonth,
      card_expiry_year as cardExpiryYear,
      tax_invoice_business_number as taxInvoiceBusinessNumber,
      tax_invoice_company_name as taxInvoiceCompanyName,
      tax_invoice_ceo_name as taxInvoiceCeoName,
      tax_invoice_address as taxInvoiceAddress,
      tax_invoice_business_type as taxInvoiceBusinessType,
      tax_invoice_business_item as taxInvoiceBusinessItem,
      tax_invoice_email as taxInvoiceEmail,
      payment_memo as paymentMemo,
      date_format(requested_at, '%Y-%m-%dT%H:%i') as requestedAt,
      card_number_encrypted is not null as hasStoredCard
    from order_payment_request
    where order_id = ${orderId}
    order by id desc
    limit 1
  `);
  const paymentRow = paymentRows?.[0] ?? null;
  return {
    header: { ...header, pickupFeeWaived, serviceChargesManual },
    lines,
    checklist: checklistRows.map((row) => row.name),
    checklistIds,
    remarksText,
    paymentRequest: paymentRow ? { ...paymentRow, hasStoredCard: Boolean(paymentRow.hasStoredCard) } : null
  };
}
async function fetchOrderLookupList(params) {
  const { startDate, endDate, phone, title } = params;
  const kstOrderDate = sql`date(convert_tz(${dandorakOrderHeader.orderDate}, '+00:00', '+09:00'))`;
  const kstOrderDateTimeText = sql`date_format(convert_tz(${dandorakOrderHeader.orderDate}, '+00:00', '+09:00'), '%Y-%m-%d %H:%i')`;
  const conditions = [sql`${kstOrderDate} >= ${startDate}`, sql`${kstOrderDate} <= ${endDate}`];
  if (phone?.trim()) {
    const normalizedPhoneKeyword = phone.trim().replace(/\D/g, '');
    const phoneLikeKeyword = normalizedPhoneKeyword || phone.trim();
    conditions.push(sql`replace(${dandorakOrderHeader.phone}, '-', '') like ${`%${phoneLikeKeyword}%`}`);
  }
  if (params.dateKeyword?.trim()) {
    conditions.push(sql`${kstOrderDateTimeText} like ${`%${params.dateKeyword.trim()}%`}`);
  }
  if (title?.trim()) {
    conditions.push(sql`${dandorakOrderHeader.title} like ${`%${title.trim()}%`}`);
  }
  return db
    .select({
      id: dandorakOrderHeader.id,
      phone: dandorakOrderHeader.phone,
      title: dandorakOrderHeader.title,
      address: dandorakOrderHeader.address,
      roadaddress: dandorakOrderHeader.roadaddress,
      detailedaddress: dandorakOrderHeader.detailedaddress,
      orderDate: sql`date_format(convert_tz(${dandorakOrderHeader.orderDate}, '+00:00', '+09:00'), '%Y-%m-%d %H:%i')`,
      printed: dandorakOrderHeader.printed,
      cancelYn: dandorakOrderHeader.cancelYn
    })
    .from(dandorakOrderHeader)
    .where(and(...conditions))
    .orderBy(desc(orderActivityAt), desc(dandorakOrderHeader.id));
}
async function fetchOrderLookupDetail(orderId) {
  const [header] = await db
    .select({
      id: dandorakOrderHeader.id,
      phone: dandorakOrderHeader.phone,
      title: dandorakOrderHeader.title,
      address: dandorakOrderHeader.address,
      roadaddress: dandorakOrderHeader.roadaddress,
      detailedaddress: dandorakOrderHeader.detailedaddress,
      orderDate: sql`date_format(convert_tz(${dandorakOrderHeader.orderDate}, '+00:00', '+09:00'), '%Y-%m-%d %H:%i')`,
      cancelYn: dandorakOrderHeader.cancelYn,
      remarks: dandorakOrderHeader.remarks,
      arrivalTime: sql`date_format(convert_tz(${dandorakOrderHeader.orderDate}, '+00:00', '+09:00'), '%m월 %d일 %H시 %i분')`
    })
    .from(dandorakOrderHeader)
    .where(eq(dandorakOrderHeader.id, orderId))
    .limit(1);
  if (!header) {
    return null;
  }
  const effectiveUnitPrice = orderDetailEffectiveUnitPriceSql();
  const lines = await db
    .select({
      detailId: dandorakOrderDetail.id,
      itemId: dandorakOrderDetail.itemId,
      itemName: dandorakItem.name,
      itemLongName: dandorakItem.longName,
      menuName: dandorakOrderDetail.menuName,
      quantity: dandorakOrderDetail.quantity,
      unitPrice: effectiveUnitPrice,
      fallbackPrice: dandorakItem.price,
      amount: sql`(${dandorakOrderDetail.quantity} * ${effectiveUnitPrice})`,
      itemType: sql`dandorak_item.item_type`
    })
    .from(dandorakOrderDetail)
    .innerJoin(dandorakItem, eq(dandorakOrderDetail.itemId, dandorakItem.id))
    .where(eq(dandorakOrderDetail.headerId, orderId))
    .orderBy(dandorakOrderDetail.id);
  const { remarksText } = parseRemarksPayload(header.remarks ?? null);
  const { remarks: _remarks, ...rest } = header;
  const quoteHeaders = await db
    .select({
      id: dandorakQuoteHeader.id,
      title: dandorakQuoteHeader.title,
      clientName: dandorakQuoteHeader.clientName,
      phone: dandorakQuoteHeader.phone,
      address: dandorakQuoteHeader.address,
      isEdited: dandorakQuoteHeader.isEdited
    })
    .from(dandorakQuoteHeader)
    .where(eq(dandorakQuoteHeader.orderHeaderId, orderId))
    .orderBy(sql`${dandorakQuoteHeader.splitGroupNo} asc`, sql`${dandorakQuoteHeader.id} asc`);
  const hasEditedQuote = quoteHeaders.some((quoteHeader) => quoteHeader.isEdited === 1);
  let quoteReceipts = [];
  if (hasEditedQuote && quoteHeaders.length > 0) {
    const quoteDetails = await db
      .select({
        quoteHeaderId: dandorakQuoteDetail.quoteHeaderId,
        menuName: dandorakQuoteDetail.menuName,
        quantity: dandorakQuoteDetail.quantity,
        unitPrice: dandorakQuoteDetail.unitPrice,
        sortOrder: dandorakQuoteDetail.sortOrder,
        itemType: sql`(
          select item_type
          from dandorak_item
          where name = ${dandorakQuoteDetail.menuName}
          limit 1
        )`
      })
      .from(dandorakQuoteDetail)
      .where(
        sql`${dandorakQuoteDetail.quoteHeaderId} in (${sql.join(
          quoteHeaders.map((headerRow) => headerRow.id),
          sql`,`
        )})`
      )
      .orderBy(dandorakQuoteDetail.quoteHeaderId, dandorakQuoteDetail.sortOrder, dandorakQuoteDetail.id);
    const detailsByHeaderId = new Map();
    quoteDetails.forEach((detail) => {
      const existing = detailsByHeaderId.get(detail.quoteHeaderId) ?? [];
      existing.push(detail);
      detailsByHeaderId.set(detail.quoteHeaderId, existing);
    });
    quoteReceipts = quoteHeaders.map((quoteHeader) => ({
      quoteId: quoteHeader.id,
      title: quoteHeader.title,
      clientName: quoteHeader.clientName,
      phone: quoteHeader.phone,
      address: quoteHeader.address,
      lines: (detailsByHeaderId.get(quoteHeader.id) ?? []).map((detail) => ({
        menuName: detail.menuName,
        quantity: detail.quantity,
        unitPrice: detail.unitPrice,
        itemType: detail.itemType ?? null,
        sortOrder: Number(detail.sortOrder)
      }))
    }));
  }
  return { ...rest, remarksText, lines, quoteReceipts };
}
const mapStoredPaymentRow = (row) => (row ? { ...row, hasStoredCard: Boolean(row.hasStoredCard) } : null);
async function fetchLatestOrderPaymentRequestByPhone(phone) {
  const phoneDigits = phone.replace(/\D/g, '');
  if (!phoneDigits) return null;
  const [rows] = await db.execute(sql`
    select
      payment.payment_method as paymentMethod,
      payment.receipt_type as receiptType,
      payment.cash_receipt_purpose as cashReceiptPurpose,
      payment.receipt_identifier_type as receiptIdentifierType,
      payment.receipt_identifier as receiptIdentifier,
      payment.card_expiry_month as cardExpiryMonth,
      payment.card_expiry_year as cardExpiryYear,
      payment.tax_invoice_business_number as taxInvoiceBusinessNumber,
      payment.tax_invoice_company_name as taxInvoiceCompanyName,
      payment.tax_invoice_ceo_name as taxInvoiceCeoName,
      payment.tax_invoice_address as taxInvoiceAddress,
      payment.tax_invoice_business_type as taxInvoiceBusinessType,
      payment.tax_invoice_business_item as taxInvoiceBusinessItem,
      payment.tax_invoice_email as taxInvoiceEmail,
      payment.payment_memo as paymentMemo,
      date_format(payment.requested_at, '%Y-%m-%dT%H:%i') as requestedAt,
      payment.card_number_encrypted is not null as hasStoredCard
    from order_payment_request payment
    inner join dandorak_order_header header on header.id = payment.order_id
    where replace(header.phone, '-', '') = ${phoneDigits}
      and header.cancel_yn = 0
    order by header.order_date desc, header.id desc, payment.id desc
    limit 1
  `);
  return mapStoredPaymentRow(rows?.[0]);
}
async function fetchLatestChannelNicknameByPhone(phone) {
  const phoneDigits = phone.replace(/\D/g, '');
  if (!phoneDigits) return null;
  const [row] = await db
    .select({ channelNickname: dandorakOrderHeader.channelNickname })
    .from(dandorakOrderHeader)
    .where(
      and(
        sql`replace(${dandorakOrderHeader.phone}, '-', '') = ${phoneDigits}`,
        eq(dandorakOrderHeader.cancelYn, 0),
        sql`${dandorakOrderHeader.channelNickname} is not null`,
        sql`trim(${dandorakOrderHeader.channelNickname}) <> ''`
      )
    )
    .orderBy(desc(dandorakOrderHeader.orderDate), desc(dandorakOrderHeader.id))
    .limit(1);
  return row?.channelNickname?.trim() || null;
}

export {
  fetchCategories,
  fetchChecklist,
  fetchCustomerRecentOrders,
  fetchDailyCategorySales,
  fetchDailyItemSales,
  fetchDailyItemTypeSales,
  fetchDailySales,
  fetchDeliveryMapOrders,
  fetchDeliveryOrders,
  fetchKeymapItems,
  fetchKitchenCategorySummary,
  fetchKitchenOrders,
  fetchLatestChannelNicknameByPhone,
  fetchLatestOrderPaymentRequestByPhone,
  fetchMonthlyCategorySales,
  fetchMonthlyItemSales,
  fetchOrderDetail,
  fetchOrderHistoryPage,
  fetchOrderLookupDetail,
  fetchOrderLookupList,
  fetchOrderMenuCategories,
  fetchOrderQuoteDetailTotals,
  fetchOrderSummaries,
  fetchRecentOrderSummaries,
  fetchSenders,
  parseOrderMenuIdSet
};

// Same membership as the keymap, without one round trip per category.
export async function selectableItemIds(phone) {
  const access = await fetchOrderMenuClientAccess(phone);
  if (access && !(access.categoryIds ?? access.itemClientIds)?.size) return [];
  const allowed = (set) => sql.join([...set], sql`, `);
  const categories = access?.categoryIds ? sql`and c.id in (${allowed(access.categoryIds)})` : sql``;
  const aliases = access?.itemClientIds
    ? sql`and exists (
    select 1 from dandorak_item_client a where a.id_item_dandorak=i.id and a.id in (${allowed(access.itemClientIds)})
  )`
    : sql``;
  const [rows] = await db.execute(sql`
    select distinct c.id categoryId,i.id itemId
    from dandorak_category c
    join dandorak_item_position p on p.category_id=c.id
    join dandorak_item i on i.id=p.item_id
    where 1=1 ${categories} ${aliases} order by c.id,i.id
  `);
  const result = new Set(rows.map((r) => r.itemId));
  if (result.has(119) || rows.some((r) => r.categoryId === 10) || access?.categoryIds?.has(10)) {
    const [pickup] = await db.execute(sql`select id from dandorak_item where id=91`);
    if (pickup.length) result.add(91);
  }
  return [...result];
}
