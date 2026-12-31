import { sql, eq, and } from 'drizzle-orm';
import {
  dandorakQuoteHeader,
  dandorakOrderHeader,
  dandorakQuoteDetail,
  dandorakItem,
  dandorakOrderDetail
} from './schema.js';
import { db } from './context.js';

const toDateTimeString = (column) => sql`date_format(${column}, '%Y-%m-%d %H:%i:%s')`;
const mapQuoteHeader = (row) => ({
  id: row.id,
  order_header_id: row.orderHeaderId,
  is_edited: row.isEdited === 1,
  first_edited_at: row.firstEditedAt,
  last_edited_at: row.lastEditedAt,
  title: row.title,
  client_name: row.clientName,
  phone: row.phone,
  address: row.address,
  total_amount: row.totalAmount,
  discount_amount: row.discountAmount,
  final_amount: row.finalAmount,
  split_group_no: row.splitGroupNo,
  split_label: row.splitLabel,
  memo: row.memo,
  created_at: row.createdAt,
  updated_at: row.updatedAt
});
async function fetchQuoteListByOrderHeaderId(orderHeaderId) {
  const rows = await db
    .select({
      id: dandorakQuoteHeader.id,
      orderHeaderId: dandorakQuoteHeader.orderHeaderId,
      isEdited: dandorakQuoteHeader.isEdited,
      firstEditedAt: toDateTimeString(dandorakQuoteHeader.firstEditedAt),
      lastEditedAt: toDateTimeString(dandorakQuoteHeader.lastEditedAt),
      title: dandorakQuoteHeader.title,
      clientName: dandorakQuoteHeader.clientName,
      phone: dandorakQuoteHeader.phone,
      address: dandorakQuoteHeader.address,
      totalAmount: dandorakQuoteHeader.totalAmount,
      discountAmount: dandorakQuoteHeader.discountAmount,
      finalAmount: dandorakQuoteHeader.finalAmount,
      splitGroupNo: dandorakQuoteHeader.splitGroupNo,
      splitLabel: dandorakQuoteHeader.splitLabel,
      memo: dandorakQuoteHeader.memo,
      createdAt: toDateTimeString(dandorakQuoteHeader.createdAt),
      updatedAt: toDateTimeString(dandorakQuoteHeader.updatedAt)
    })
    .from(dandorakQuoteHeader)
    .where(eq(dandorakQuoteHeader.orderHeaderId, orderHeaderId))
    .orderBy(sql`${dandorakQuoteHeader.splitGroupNo} asc`, sql`${dandorakQuoteHeader.id} asc`);
  return rows.map(mapQuoteHeader);
}
async function fetchPrimaryQuoteByOrderHeaderId(orderHeaderId) {
  const [row] = await db
    .select({
      id: dandorakQuoteHeader.id,
      orderHeaderId: dandorakQuoteHeader.orderHeaderId,
      isEdited: dandorakQuoteHeader.isEdited,
      firstEditedAt: toDateTimeString(dandorakQuoteHeader.firstEditedAt),
      lastEditedAt: toDateTimeString(dandorakQuoteHeader.lastEditedAt),
      title: dandorakQuoteHeader.title,
      clientName: dandorakQuoteHeader.clientName,
      phone: dandorakQuoteHeader.phone,
      address: dandorakQuoteHeader.address,
      totalAmount: dandorakQuoteHeader.totalAmount,
      discountAmount: dandorakQuoteHeader.discountAmount,
      finalAmount: dandorakQuoteHeader.finalAmount,
      splitGroupNo: dandorakQuoteHeader.splitGroupNo,
      splitLabel: dandorakQuoteHeader.splitLabel,
      memo: dandorakQuoteHeader.memo,
      createdAt: toDateTimeString(dandorakQuoteHeader.createdAt),
      updatedAt: toDateTimeString(dandorakQuoteHeader.updatedAt)
    })
    .from(dandorakQuoteHeader)
    .where(eq(dandorakQuoteHeader.orderHeaderId, orderHeaderId))
    .orderBy(sql`${dandorakQuoteHeader.splitGroupNo} asc`, sql`${dandorakQuoteHeader.id} asc`)
    .limit(1);
  return row ? mapQuoteHeader(row) : null;
}
async function fetchConsolidatedQuoteCandidates(representativeOrderId, options) {
  const representativeQuote = await fetchPrimaryQuoteByOrderHeaderId(representativeOrderId);
  if (!representativeQuote) return null;
  const normalizedRepresentativePhone = (representativeQuote.phone ?? '').replace(/\D/g, '');
  const safeOffset = Math.max(0, Math.trunc(options.offset ?? 0));
  const safeLimit = Math.min(50, Math.max(1, Math.trunc(options.limit ?? 10)));
  const normalizedPhone = sql`replace(replace(replace(replace(coalesce(${dandorakQuoteHeader.phone}, ''), '-', ''), ' ', ''), '(', ''), ')', '')`;
  const phoneGroupFilter =
    options.group === 'same'
      ? sql`${normalizedPhone} = ${normalizedRepresentativePhone}`
      : sql`${normalizedPhone} <> ${normalizedRepresentativePhone}`;
  const rows = await db
    .select({
      quoteId: dandorakQuoteHeader.id,
      orderHeaderId: dandorakQuoteHeader.orderHeaderId,
      title: dandorakQuoteHeader.title,
      phone: dandorakQuoteHeader.phone,
      orderDate: sql`date_format(convert_tz(${dandorakOrderHeader.orderDate}, '+00:00', '+09:00'), '%Y-%m-%d')`,
      orderTime: sql`date_format(convert_tz(${dandorakOrderHeader.orderDate}, '+00:00', '+09:00'), '%H:%i')`,
      productQuantity: sql`coalesce((
        select sum(qd.quantity)
        from dandorak_quote_detail qd
        left join dandorak_item item on item.name = qd.menu_name
        where qd.quote_header_id = ${dandorakQuoteHeader.id}
          and upper(coalesce(item.item_type, '')) = 'PRODUCT'
      ), 0)`,
      totalAmount: dandorakQuoteHeader.finalAmount
    })
    .from(dandorakQuoteHeader)
    .innerJoin(dandorakOrderHeader, eq(dandorakQuoteHeader.orderHeaderId, dandorakOrderHeader.id))
    .where(and(eq(dandorakOrderHeader.cancelYn, 0), phoneGroupFilter))
    .orderBy(
      sql`case when ${dandorakQuoteHeader.id} = ${representativeQuote.id} then 0 else 1 end asc`,
      sql`${dandorakOrderHeader.orderDate} desc`,
      sql`${dandorakQuoteHeader.id} desc`
    )
    .limit(safeLimit + 1)
    .offset(safeOffset);
  const candidates = rows.slice(0, safeLimit).map((row) => ({
    ...row,
    productQuantity: Number(row.productQuantity ?? 0),
    totalAmount: Number(row.totalAmount ?? 0),
    samePhone: (row.phone ?? '').replace(/\D/g, '') === normalizedRepresentativePhone
  }));
  const representative = candidates.find((candidate) => candidate.quoteId === representativeQuote.id) ?? {
    quoteId: representativeQuote.id,
    orderHeaderId: representativeQuote.order_header_id,
    title: representativeQuote.title,
    phone: representativeQuote.phone,
    orderDate: '',
    orderTime: '',
    productQuantity: 0,
    totalAmount: representativeQuote.final_amount,
    samePhone: true
  };
  return { representative, candidates, hasMore: rows.length > safeLimit };
}
async function fetchQuoteById(quoteId, { includeOrderPhone = false } = {}) {
  const [header] = await db
    .select({
      id: dandorakQuoteHeader.id,
      orderHeaderId: dandorakQuoteHeader.orderHeaderId,
      isEdited: dandorakQuoteHeader.isEdited,
      firstEditedAt: toDateTimeString(dandorakQuoteHeader.firstEditedAt),
      lastEditedAt: toDateTimeString(dandorakQuoteHeader.lastEditedAt),
      title: dandorakQuoteHeader.title,
      clientName: dandorakQuoteHeader.clientName,
      phone: dandorakQuoteHeader.phone,
      address: dandorakQuoteHeader.address,
      totalAmount: dandorakQuoteHeader.totalAmount,
      discountAmount: dandorakQuoteHeader.discountAmount,
      finalAmount: dandorakQuoteHeader.finalAmount,
      splitGroupNo: dandorakQuoteHeader.splitGroupNo,
      splitLabel: dandorakQuoteHeader.splitLabel,
      memo: dandorakQuoteHeader.memo,
      createdAt: toDateTimeString(dandorakQuoteHeader.createdAt),
      updatedAt: toDateTimeString(dandorakQuoteHeader.updatedAt),
      orderDate: sql`date_format(convert_tz(${dandorakOrderHeader.orderDate}, '+00:00', '+09:00'), '%Y-%m-%d %H:%i')`,
      orderPhone: dandorakOrderHeader.phone,
      orderRoadAddress: dandorakOrderHeader.roadaddress,
      orderAddress: dandorakOrderHeader.address,
      orderDetailedAddress: dandorakOrderHeader.detailedaddress
    })
    .from(dandorakQuoteHeader)
    .innerJoin(dandorakOrderHeader, eq(dandorakQuoteHeader.orderHeaderId, dandorakOrderHeader.id))
    .where(eq(dandorakQuoteHeader.id, quoteId))
    .limit(1);
  if (!header) {
    return null;
  }
  const details = await db
    .select({
      id: dandorakQuoteDetail.id,
      menuName: dandorakQuoteDetail.menuName,
      quantity: dandorakQuoteDetail.quantity,
      unitPrice: dandorakQuoteDetail.unitPrice,
      lineAmount: dandorakQuoteDetail.lineAmount,
      sortOrder: dandorakQuoteDetail.sortOrder,
      memo: dandorakQuoteDetail.memo,
      itemType: sql`dandorak_item.item_type`
    })
    .from(dandorakQuoteDetail)
    .leftJoin(dandorakItem, eq(dandorakQuoteDetail.menuName, dandorakItem.name))
    .where(eq(dandorakQuoteDetail.quoteHeaderId, header.id))
    .orderBy(dandorakQuoteDetail.sortOrder, dandorakQuoteDetail.id);
  const orderDetailRows = await db
    .select({
      menuName: dandorakItem.name,
      itemType: sql`dandorak_item.item_type`,
      sortOrder: sql`row_number() over (order by ${dandorakOrderDetail.id} asc)`
    })
    .from(dandorakOrderDetail)
    .innerJoin(dandorakItem, eq(dandorakOrderDetail.itemId, dandorakItem.id))
    .where(eq(dandorakOrderDetail.headerId, header.orderHeaderId))
    .orderBy(dandorakOrderDetail.id);
  const orderDetailBySortOrder = new Map(orderDetailRows.map((row) => [Number(row.sortOrder), row]));
  const isEditedQuote = header.isEdited === 1;
  return {
    ...mapQuoteHeader(header),
    order_date: header.orderDate ?? null,
    ...(includeOrderPhone ? { order_phone: header.orderPhone ?? null } : {}),
    order_road_address: header.orderRoadAddress ?? null,
    order_address: header.orderAddress ?? null,
    order_detailed_address: header.orderDetailedAddress ?? null,
    details: details.map((detail) => {
      const orderDetail = orderDetailBySortOrder.get(Number(detail.sortOrder));
      return {
        id: detail.id,
        menu_name: isEditedQuote ? detail.menuName : (orderDetail?.menuName ?? detail.menuName),
        quantity: detail.quantity,
        unit_price: detail.unitPrice,
        line_amount: detail.lineAmount,
        sort_order: detail.sortOrder,
        memo: detail.memo,
        item_type: isEditedQuote
          ? (detail.itemType ?? null)
          : (orderDetail?.itemType ?? detail.itemType ?? null)
      };
    })
  };
}
async function hasEditedQuoteByOrderHeaderId(orderHeaderId) {
  const rows = await db
    .select({ count: sql`count(*)` })
    .from(dandorakQuoteHeader)
    .where(
      sql`${dandorakQuoteHeader.orderHeaderId} = ${orderHeaderId} and ${dandorakQuoteHeader.isEdited} = 1`
    );
  return Number(rows[0]?.count ?? 0) > 0;
}

export {
  fetchConsolidatedQuoteCandidates,
  fetchPrimaryQuoteByOrderHeaderId,
  fetchQuoteById,
  fetchQuoteListByOrderHeaderId,
  hasEditedQuoteByOrderHeaderId
};
