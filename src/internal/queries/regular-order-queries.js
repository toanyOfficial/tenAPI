import { eq, and, isNotNull, ne, asc, sql, gt, lte, desc } from 'drizzle-orm';
import { resolveRegularClientMinimumOrderAmount } from './regular-order-validation.js';
import {
  dandorakItem,
  dandorakCategory,
  dandorakItemPosition,
  dandorakClient,
  dandorakOrderHeader,
  dandorakOrderDetail,
  dandorakItemClient
} from './schema.js';
import { db } from './context.js';

const resultRows = (result) => {
  if (!Array.isArray(result)) return [];
  return Array.isArray(result[0]) ? result[0] : result;
};
const fetchDistrictMinimumRows = async (executor) => {
  const result = await executor.execute(sql`
    select province, district, minimum_order_amount
    from district_master
  `);
  return resultRows(result);
};
async function fetchRegularOrderClients(managerPhone, isAdmin, clientPhone) {
  const [rows, districtPolicies] = await Promise.all([
    db
      .select({
        id: dandorakClient.id,
        phone: dandorakClient.phone,
        title: dandorakClient.title,
        managerName: dandorakClient.managerName,
        managerPhone: dandorakClient.managerPhone,
        address: dandorakClient.address,
        roadAddress: dandorakClient.roadAddress,
        detailedAddress: dandorakClient.detailedAddress,
        deliveryQty: dandorakClient.deliveryQty,
        pickupQty: dandorakClient.pickupQty,
        typeQtyLimitYn: dandorakClient.typeQtyLimitYn,
        taxInvoiceSettleType: dandorakClient.taxInvoiceSettleType,
        paymentSettleType: dandorakClient.paymentSettleType,
        paymentMethod: dandorakClient.paymentMethod,
        remarks: dandorakClient.remarks,
        itemSet: dandorakClient.itemSet,
        categorySet: dandorakClient.categorySet
      })
      .from(dandorakClient)
      .where(
        isAdmin
          ? sql`1 = 1`
          : clientPhone
            ? sql`replace(${dandorakClient.phone}, '-', '') = ${clientPhone.replace(/\D/g, '')}`
            : and(eq(dandorakClient.managerPhone, managerPhone ?? ''), sql`${dandorakClient.id} is not null`)
      )
      .orderBy(asc(dandorakClient.title)),
    fetchDistrictMinimumRows(db)
  ]);
  return rows.map((row) => ({
    id: row.id,
    phone: row.phone,
    title: row.title,
    managerName: row.managerName,
    managerPhone: row.managerPhone,
    address: row.address,
    roadAddress: row.roadAddress,
    detailedAddress: row.detailedAddress,
    deliveryQty: row.deliveryQty == null ? null : Number(row.deliveryQty),
    pickupQty: row.pickupQty == null ? null : Number(row.pickupQty),
    typeQtyLimitYn: Number(row.typeQtyLimitYn ?? 1),
    taxInvoiceSettleType: Number(row.taxInvoiceSettleType ?? 1),
    paymentSettleType: Number(row.paymentSettleType ?? 1),
    paymentMethod: row.paymentMethod ?? 'BANK_TRANSFER',
    minimumOrderAmount: resolveRegularClientMinimumOrderAmount(
      `${row.roadAddress ?? ''} ${row.address ?? ''}`,
      districtPolicies
    ),
    remarks: row.remarks,
    itemSet: row.itemSet,
    categorySet: row.categorySet
  }));
}
async function fetchRegularOrderPaymentProfile(phone) {
  const normalizedPhone = phone.replace(/\D/g, '');
  const [vendorResult, paymentResult] = await Promise.all([
    db.execute(sql`
      select vendor_id as vendorId, official_name as officialName, phone,
        channel_nickname as channelNickname, business_no as businessNo,
        business_no_digits as businessNoDigits, unique_no as uniqueNo,
        unique_no_digits as uniqueNoDigits, representative_name as representativeName,
        address, date_format(open_date, '%Y-%m-%d') as openDate,
        primary_email as primaryEmail, memo
      from vendor_master
      where replace(replace(replace(phone, '-', ''), ' ', ''), '.', '') = ${normalizedPhone}
      order by vendor_id desc
    `),
    db.execute(sql`
      select payment.tax_invoice_business_number as taxInvoiceBusinessNumber,
        payment.tax_invoice_company_name as taxInvoiceCompanyName,
        payment.tax_invoice_ceo_name as taxInvoiceCeoName,
        payment.tax_invoice_address as taxInvoiceAddress,
        payment.tax_invoice_business_type as taxInvoiceBusinessType,
        payment.tax_invoice_business_item as taxInvoiceBusinessItem,
        payment.tax_invoice_email as taxInvoiceEmail
      from order_payment_request payment
      inner join dandorak_order_header header on header.id = payment.order_id
      where replace(replace(replace(header.phone, '-', ''), ' ', ''), '.', '') = ${normalizedPhone}
      order by coalesce(payment.updated_at, payment.created_at) desc, payment.id desc
      limit 1
    `)
  ]);
  const vendors = resultRows(vendorResult);
  const payment = resultRows(paymentResult)[0];

  const vendor = vendors.length === 1 ? vendors[0] : null;
  const textValue = (value) => (value == null ? '' : String(value));
  return {
    vendorMatchCount: vendors.length,
    vendor: vendor
      ? {
          vendorId: Number(vendor.vendorId),
          officialName: textValue(vendor.officialName),
          phone: textValue(vendor.phone),
          channelNickname: textValue(vendor.channelNickname),
          businessNo: vendor.businessNo == null ? null : textValue(vendor.businessNo),
          businessNoDigits: vendor.businessNoDigits == null ? null : textValue(vendor.businessNoDigits),
          uniqueNo: vendor.uniqueNo == null ? null : textValue(vendor.uniqueNo),
          uniqueNoDigits: vendor.uniqueNoDigits == null ? null : textValue(vendor.uniqueNoDigits),
          representativeName: vendor.representativeName == null ? null : textValue(vendor.representativeName),
          address: vendor.address == null ? null : textValue(vendor.address),
          openDate: vendor.openDate == null ? null : textValue(vendor.openDate),
          primaryEmail: vendor.primaryEmail == null ? null : textValue(vendor.primaryEmail),
          memo: vendor.memo == null ? null : textValue(vendor.memo)
        }
      : null,
    latestPayment: payment
      ? {
          taxInvoiceBusinessNumber: textValue(payment.taxInvoiceBusinessNumber),
          taxInvoiceCompanyName: textValue(payment.taxInvoiceCompanyName),
          taxInvoiceCeoName: textValue(payment.taxInvoiceCeoName),
          taxInvoiceAddress: textValue(payment.taxInvoiceAddress),
          taxInvoiceBusinessType: textValue(payment.taxInvoiceBusinessType),
          taxInvoiceBusinessItem: textValue(payment.taxInvoiceBusinessItem),
          taxInvoiceEmail: textValue(payment.taxInvoiceEmail)
        }
      : null
  };
}
async function fetchRegularOrderItemClientItems() {
  const rows = await db
    .select({
      itemClientId: dandorakItemClient.id,
      itemClientName: dandorakItemClient.nameItemClient,
      itemId: dandorakItem.id,
      itemName: dandorakItem.name,
      longName: dandorakItem.longName,
      mainDish: dandorakItem.mainDish,
      price: dandorakItem.price,
      categoryId: dandorakCategory.id,
      categoryName: dandorakCategory.name,
      itemType: dandorakItem.itemType
    })
    .from(dandorakItemClient)
    .innerJoin(dandorakItem, eq(dandorakItemClient.itemIdDandorak, dandorakItem.id))
    .leftJoin(dandorakItemPosition, eq(dandorakItemPosition.itemId, dandorakItem.id))
    .leftJoin(dandorakCategory, eq(dandorakCategory.id, dandorakItemPosition.categoryId))
    .where(ne(dandorakItem.id, 119))
    .orderBy(asc(dandorakItemClient.id), asc(dandorakCategory.id));
  const dedupedByItemClientId = new Map();
  rows.forEach((row) => {
    const categoryId = row.categoryId == null ? null : Number(row.categoryId);
    const existing = dedupedByItemClientId.get(row.itemClientId);
    if (existing && (existing.categoryId != null || categoryId == null)) {
      return;
    }
    dedupedByItemClientId.set(row.itemClientId, {
      itemClientId: row.itemClientId,
      itemClientName: row.itemClientName,
      itemId: row.itemId,
      itemName: row.itemName,
      longName: row.longName,
      mainDish: row.mainDish,
      price: row.price,
      categoryId,
      categoryName: row.categoryName ?? '미지정',
      itemType: row.itemType
    });
  });
  return Array.from(dedupedByItemClientId.values());
}
async function fetchRegularOrderCategoryItems() {
  const rows = await db
    .select({
      itemId: dandorakItem.id,
      itemName: dandorakItem.name,
      longName: dandorakItem.longName,
      mainDish: dandorakItem.mainDish,
      price: dandorakItem.price,
      categoryId: dandorakCategory.id,
      categoryName: dandorakCategory.name,
      itemType: dandorakItem.itemType
    })
    .from(dandorakItemPosition)
    .innerJoin(dandorakItem, eq(dandorakItem.id, dandorakItemPosition.itemId))
    .innerJoin(dandorakCategory, eq(dandorakCategory.id, dandorakItemPosition.categoryId))
    .where(
      and(
        isNotNull(dandorakItemPosition.itemId),
        isNotNull(dandorakItemPosition.categoryId),
        eq(dandorakItem.itemType, 'PRODUCT'),
        ne(dandorakItem.id, 119)
      )
    )
    .orderBy(asc(dandorakCategory.id), asc(dandorakItemPosition.seq), asc(dandorakItem.id));
  return rows.map((row) => ({
    itemClientId: null,
    itemClientName: row.itemName,
    itemId: row.itemId,
    itemName: row.itemName,
    longName: row.longName,
    mainDish: row.mainDish,
    price: row.price,
    categoryId: row.categoryId,
    categoryName: row.categoryName ?? '미지정',
    itemType: row.itemType
  }));
}
async function fetchRegularOrderTransportItem() {
  const [item] = await db
    .select({ id: dandorakItem.id, name: dandorakItem.name, price: dandorakItem.price })
    .from(dandorakItem)
    .where(eq(dandorakItem.id, 119))
    .limit(1);
  return item ?? null;
}
async function fetchRegularOrderHeaderIdsInRange(client, startMonth, endMonth) {
  const safeStartMonth = startMonth.replace(/\D/g, '').slice(0, 6);
  const safeEndMonth = endMonth.replace(/\D/g, '').slice(0, 6);
  if (!/^\d{6}$/.test(safeStartMonth) || !/^\d{6}$/.test(safeEndMonth)) {
    throw new Error('월 형식이 올바르지 않습니다.');
  }
  const filterExpression = sql`date_format(convert_tz(${dandorakOrderHeader.orderDate}, '+00:00', '+09:00'), '%Y%m')`;
  const rows = await db
    .select({ headerId: dandorakOrderHeader.id })
    .from(dandorakOrderHeader)
    .where(
      and(
        eq(dandorakOrderHeader.cancelYn, 0),
        eq(dandorakOrderHeader.phone, client.phone),
        sql`${filterExpression} >= ${safeStartMonth}`,
        sql`${filterExpression} <= ${safeEndMonth}`
      )
    )
    .orderBy(asc(dandorakOrderHeader.orderDate), asc(dandorakOrderHeader.id));
  return rows.map((row) => row.headerId);
}
const isTransport =
  sql`(${dandorakOrderDetail.itemId} = 119 or trim(coalesce(${dandorakOrderDetail.menuName}, '')) = '운송비')`.mapWith(
    Number
  );
const settlementAmount =
  sql`sum(${dandorakOrderDetail.quantity} * coalesce(${dandorakOrderDetail.unitPrice}, ${dandorakItem.price}))`.mapWith(
    Number
  );
const settlementDate = dandorakOrderHeader.orderDate;
function settlementFilter(client, startMonth, endMonth) {
  const month = /^\d{4}-(0[1-9]|1[0-2])$/;
  if (!month.test(startMonth) || !month.test(endMonth) || startMonth > endMonth) {
    throw new Error('월 범위를 올바르게 선택해 주세요.');
  }
  return and(
    eq(dandorakOrderHeader.cancelYn, 0),
    eq(dandorakOrderHeader.phone, client.phone),
    sql`${settlementDate} >= convert_tz(${startMonth + '-01 00:00:00'}, '+09:00', '+00:00')`,
    sql`${settlementDate} < convert_tz(date_add(${endMonth + '-01 00:00:00'}, interval 1 month), '+09:00', '+00:00')`
  );
}
async function fetchRegularSettlementByMonth(client, startMonth, endMonth) {
  const monthExpression = sql`date_format(convert_tz(${settlementDate}, '+00:00', '+09:00'), '%Y-%m')`;
  const rows = await db
    .select({ settlementMonth: monthExpression, lineAmount: settlementAmount })
    .from(dandorakOrderHeader)
    .innerJoin(dandorakOrderDetail, eq(dandorakOrderDetail.headerId, dandorakOrderHeader.id))
    .innerJoin(dandorakItem, eq(dandorakOrderDetail.itemId, dandorakItem.id))
    .where(settlementFilter(client, startMonth, endMonth))
    .groupBy(monthExpression)
    .orderBy(asc(monthExpression));
  return rows;
}
async function fetchRegularSettlementItems(client, startMonth, endMonth) {
  const menuName = sql`case when ${isTransport} then '운송비' else ${dandorakOrderDetail.menuName} end`;
  return db
    .select({
      menuName,
      quantity: sql`case when max(${isTransport}) = 1
        then count(distinct ${dandorakOrderHeader.id})
        else sum(${dandorakOrderDetail.quantity}) end`.mapWith(Number),
      amount: settlementAmount
    })
    .from(dandorakOrderHeader)
    .innerJoin(dandorakOrderDetail, eq(dandorakOrderDetail.headerId, dandorakOrderHeader.id))
    .innerJoin(dandorakItem, eq(dandorakOrderDetail.itemId, dandorakItem.id))
    .where(settlementFilter(client, startMonth, endMonth))
    .groupBy(menuName)
    .orderBy(desc(settlementAmount), asc(menuName));
}
async function fetchRegularOrderHistory(client, limitPast) {
  const nowDate = new Date().toISOString().slice(0, 10);
  const selectBase = {
    headerId: dandorakOrderHeader.id,
    orderDate: sql`date_format(convert_tz(${dandorakOrderHeader.orderDate}, '+00:00', '+09:00'), '%Y-%m-%d')`,
    departTime: sql`coalesce(${dandorakOrderHeader.departTime}, date_format(convert_tz(${dandorakOrderHeader.orderDate}, '+00:00', '+09:00'), '%H%i'))`,
    isTransport,
    itemClientName: sql`coalesce(${dandorakItemClient.nameItemClient}, ${dandorakOrderDetail.menuName}, ${dandorakItem.name})`,
    quantity: dandorakOrderDetail.quantity,
    lineAmount: sql`(${dandorakOrderDetail.quantity} * coalesce(${dandorakOrderDetail.unitPrice}, ${dandorakItem.price}))`
  };
  const futureRows = await db
    .select(selectBase)
    .from(dandorakOrderHeader)
    .innerJoin(dandorakOrderDetail, eq(dandorakOrderDetail.headerId, dandorakOrderHeader.id))
    .innerJoin(dandorakItem, eq(dandorakOrderDetail.itemId, dandorakItem.id))
    .leftJoin(dandorakItemClient, eq(dandorakItemClient.itemIdDandorak, dandorakOrderDetail.itemId))
    .where(
      and(
        eq(dandorakOrderHeader.cancelYn, 0),
        eq(dandorakOrderHeader.phone, client.phone),
        gt(sql`date(convert_tz(${dandorakOrderHeader.orderDate}, '+00:00', '+09:00'))`, nowDate)
      )
    )
    .orderBy(asc(dandorakOrderHeader.orderDate), asc(dandorakOrderDetail.id));
  const pastRows = await db
    .select(selectBase)
    .from(dandorakOrderHeader)
    .innerJoin(dandorakOrderDetail, eq(dandorakOrderDetail.headerId, dandorakOrderHeader.id))
    .innerJoin(dandorakItem, eq(dandorakOrderDetail.itemId, dandorakItem.id))
    .leftJoin(dandorakItemClient, eq(dandorakItemClient.itemIdDandorak, dandorakOrderDetail.itemId))
    .where(
      and(
        eq(dandorakOrderHeader.cancelYn, 0),
        eq(dandorakOrderHeader.phone, client.phone),
        lte(sql`date(convert_tz(${dandorakOrderHeader.orderDate}, '+00:00', '+09:00'))`, nowDate)
      )
    )
    .orderBy(desc(dandorakOrderHeader.orderDate), asc(dandorakOrderDetail.id))
    .limit(Math.max(0, limitPast));
  return {
    futureRows,
    pastRows
  };
}

export {
  fetchRegularOrderCategoryItems,
  fetchRegularOrderClients,
  fetchRegularOrderHeaderIdsInRange,
  fetchRegularOrderHistory,
  fetchRegularOrderItemClientItems,
  fetchRegularOrderPaymentProfile,
  fetchRegularOrderTransportItem,
  fetchRegularSettlementByMonth,
  fetchRegularSettlementItems
};
