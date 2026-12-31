// Adapted from dandorak_web e8514ac, lib/regular-order-queries.ts
import { orderLineUnitPrice } from './order-line-pricing.js';
import { desc, eq, sql } from 'drizzle-orm';
import { db } from './db.js';
import { syncOrderAvailability } from './order-availability-sync.js';
import { notificationWriteValues } from './order-notification.js';
import {
  calculateRegularOrderTransport,
  resolveRegularClientMinimumOrderAmount,
  validateRegularOrderProducts
} from './regular-order-validation.js';
import { buildRegularOrderHeaderRemarks } from './regular-order-remarks.js';
import {
  dandorakClient,
  dandorakItem,
  dandorakItemClient,
  dandorakOrderDetail,
  dandorakOrderHeader,
  dandorakQuoteDetail,
  dandorakQuoteHeader
} from '../queries/schema.js';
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
export const RegularOrderValidationError = class extends Error {};
async function createRegularOrder(payload) {
  return db.transaction(async (tx) => {
    const [client] = await tx
      .select({
        id: dandorakClient.id,
        phone: dandorakClient.phone,
        title: dandorakClient.title,
        managerName: dandorakClient.managerName,
        address: dandorakClient.address,
        roadAddress: dandorakClient.roadAddress,
        latitude: dandorakClient.latitude,
        longitude: dandorakClient.longitude,
        deliveryQty: dandorakClient.deliveryQty,
        pickupQty: dandorakClient.pickupQty,
        typeQtyLimitYn: dandorakClient.typeQtyLimitYn,
        remarks: dandorakClient.remarks
      })
      .from(dandorakClient)
      .where(eq(dandorakClient.id, payload.clientId))
      .limit(1);
    if (!client) {
      throw new Error('거래처를 찾을 수 없습니다.');
    }
    const districtPolicies = await fetchDistrictMinimumRows(tx);
    const minimumOrderAmount = resolveRegularClientMinimumOrderAmount(
      `${client.roadAddress ?? ''} ${client.address ?? ''}`,
      districtPolicies
    );
    const itemClientIds = [
      ...new Set(payload.rows.map((row) => row.itemClientId).filter((id) => id != null))
    ];
    const directItemIds = [...new Set(payload.rows.map((row) => row.itemId).filter((id) => id != null))];
    const mappedItems = itemClientIds.length
      ? await tx
          .select({
            itemClientId: dandorakItemClient.id,
            itemId: dandorakItem.id,
            itemName: dandorakItem.name,
            price: dandorakItem.price,
            itemType: dandorakItem.itemType
          })
          .from(dandorakItemClient)
          .innerJoin(dandorakItem, eq(dandorakItemClient.itemIdDandorak, dandorakItem.id))
          .where(sql`${dandorakItemClient.id} in (${sql.join(itemClientIds, sql`,`)})`)
      : [];
    const directItems = directItemIds.length
      ? await tx
          .select({
            itemId: dandorakItem.id,
            itemName: dandorakItem.name,
            price: dandorakItem.price,
            itemType: dandorakItem.itemType
          })
          .from(dandorakItem)
          .where(sql`${dandorakItem.id} in (${sql.join(directItemIds, sql`,`)})`)
      : [];
    const mappedItemByClientId = new Map(mappedItems.map((row) => [row.itemClientId, row]));
    const directItemById = new Map(directItems.map((row) => [row.itemId, row]));
    const menuRows = payload.rows.map((row) => {
      const mapped =
        row.itemClientId != null
          ? mappedItemByClientId.get(row.itemClientId)
          : row.itemId != null
            ? directItemById.get(row.itemId)
            : void 0;
      if (!mapped) {
        throw new Error('일부 메뉴가 맵핑되지 않았습니다.');
      }
      return {
        itemId: mapped.itemId,
        menuName: mapped.itemName,
        quantity: row.qty,
        unitPrice: orderLineUnitPrice(mapped.price, void 0),
        itemType: mapped.itemType
      };
    });
    if (menuRows.some((row) => row.itemId === 119)) {
      throw new RegularOrderValidationError(
        '배송비와 수거비는 거래처 설정에 따라 자동으로 적용됩니다. 메뉴에서 운송비를 제외해주세요.'
      );
    }
    const productValidation = validateRegularOrderProducts(
      minimumOrderAmount,
      menuRows,
      Number(client.typeQtyLimitYn ?? 1) !== 0
    );
    if (productValidation.message) {
      throw new RegularOrderValidationError(productValidation.message);
    }
    const transport = calculateRegularOrderTransport({
      deliveryQty: client.deliveryQty,
      pickupQty: client.pickupQty,
      pickupRequested: payload.pickupRequested !== false,
      unitPrice: 0
    });
    if (transport.totalQty > 0) {
      const [deliveryItem] = await tx
        .select({ id: dandorakItem.id, name: dandorakItem.name, price: dandorakItem.price })
        .from(dandorakItem)
        .where(eq(dandorakItem.id, 119))
        .limit(1);
      if (
        !deliveryItem ||
        !Number.isSafeInteger(deliveryItem.price) ||
        deliveryItem.price <= 0 ||
        deliveryItem.price > 8388607
      ) {
        throw new Error('배송/수거(119) 품목의 유효한 DB 단가를 확인할 수 없습니다.');
      }
      menuRows.push({
        itemId: deliveryItem.id,
        menuName: deliveryItem.name,
        quantity: transport.totalQty,
        unitPrice: orderLineUnitPrice(deliveryItem.price, void 0),
        itemType: deliveryItem.id === 119 ? 'SERVICE' : 'OTHER'
      });
    }
    const productCount = menuRows.reduce((sum, row) => sum + row.quantity, 0);
    const orderHeaderRemarks = buildRegularOrderHeaderRemarks(
      payload.remarks,
      client.remarks,
      payload.pickupRequested !== false
    );
    const nextHeaderId = payload.headerId;
    const now = new Date();
    const notification = notificationWriteValues(payload.orderDate, 'CREATE', now);
    await tx.insert(dandorakOrderHeader).values({
      id: nextHeaderId,
      phone: client.phone,
      title: client.title,
      address: client.address,
      roadaddress: client.roadAddress,
      detailedaddress: payload.detailedAddress,
      latitude: client.latitude ?? null,
      longitude: client.longitude ?? null,
      remarks: orderHeaderRemarks,
      sender: null,
      receiver: client.managerName,
      departTime: payload.departTime,
      productCount,
      orderDate: sql`convert_tz(str_to_date(concat(${payload.orderDate}, ' ', ${payload.departTime}), '%Y-%m-%d %H%i'), '+09:00', '+00:00')`,
      idx: null,
      completeFlag: '0',
      printed: 0,
      cancelYn: 0,
      createdAt: now,
      updatedAt: now,
      lastModifiedAt: now,
      createdBy: payload.createdBy ?? client.phone,
      updatedBy: payload.updatedBy ?? payload.createdBy ?? client.phone,
      ...(notification ?? {})
    });
    const payment = payload.payment;
    const paymentMethod = payment?.paymentMethod ?? 'CARD_ONSITE';
    const receiptType = paymentMethod === 'BANK_TRANSFER' ? 'TAX_INVOICE' : 'NONE';
    const requestedAt = paymentMethod === 'CARD_ONLINE' ? `${payload.orderDate} 00:00:00` : null;
    await tx.execute(sql`
      insert into order_payment_request (
        order_id, payment_method, receipt_type, card_number_encrypted,
        card_expiry_month, card_expiry_year, tax_invoice_business_number,
        tax_invoice_company_name, tax_invoice_ceo_name, tax_invoice_address,
        tax_invoice_business_type, tax_invoice_business_item, tax_invoice_email, requested_at
      ) values (
        ${nextHeaderId}, ${paymentMethod}, ${receiptType}, ${payment?.cardNumberEncrypted ?? null},
        ${payment?.cardExpiryMonth ?? null}, ${payment?.cardExpiryYear ?? null},
        ${payment?.taxInvoiceBusinessNumber ?? null}, ${payment?.taxInvoiceCompanyName ?? null},
        ${payment?.taxInvoiceCeoName ?? null}, ${payment?.taxInvoiceAddress ?? null},
        ${payment?.taxInvoiceBusinessType ?? null}, ${payment?.taxInvoiceBusinessItem ?? null},
        ${payment?.taxInvoiceEmail ?? null}, ${requestedAt}
      )
    `);
    const [paymentCountRows] = await tx.execute(sql`
      select count(*) as payment_count
      from order_payment_request
      where order_id = ${nextHeaderId}
    `);
    if (Number(paymentCountRows?.[0]?.payment_count ?? 0) !== 1) {
      throw new Error('주문별 결제정보는 반드시 1건이어야 합니다.');
    }
    const details = [...menuRows];
    await tx.insert(dandorakOrderDetail).values(
      details.map((row) => ({
        headerId: nextHeaderId,
        itemId: row.itemId,
        menuName: row.menuName,
        quantity: row.quantity,
        unitPrice: row.unitPrice
      }))
    );
    const quoteDetails = details.map((row, index) => ({
      sortOrder: index + 1,
      menuName: row.menuName,
      quantity: row.quantity,
      unitPrice: row.unitPrice,
      lineAmount: row.quantity * row.unitPrice
    }));
    const totalAmount = quoteDetails.reduce((sum, row) => sum + row.lineAmount, 0);
    const quoteInsertResult = await tx.insert(dandorakQuoteHeader).values({
      orderHeaderId: nextHeaderId,
      title: client.title,
      clientName: client.title,
      phone: client.phone,
      address: client.address,
      totalAmount,
      discountAmount: 0,
      finalAmount: totalAmount,
      splitGroupNo: 1,
      splitLabel: null,
      memo: payload.remarks || null
    });
    const quotePacket = Array.isArray(quoteInsertResult) ? quoteInsertResult[0] : quoteInsertResult;
    const quoteHeaderId = Number(quotePacket.insertId ?? 0);
    if (!Number.isFinite(quoteHeaderId) || quoteHeaderId <= 0) {
      throw new Error('견적서 헤더 생성에 실패했습니다.');
    }
    if (quoteDetails.length > 0) {
      await tx.insert(dandorakQuoteDetail).values(
        quoteDetails.map((row) => ({
          quoteHeaderId,
          sortOrder: row.sortOrder,
          menuName: row.menuName,
          quantity: row.quantity,
          unitPrice: row.unitPrice,
          lineAmount: row.lineAmount,
          memo: null
        }))
      );
    }
    await syncOrderAvailability(tx, nextHeaderId);
    return { headerId: nextHeaderId };
  });
}
export { createRegularOrder };
