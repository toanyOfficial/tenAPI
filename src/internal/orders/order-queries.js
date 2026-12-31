// Adapted from dandorak_web e8514ac, lib/order-queries.ts

import { reconcileOrderServiceCharges, countsForPickup } from './order-service-charges.js';
import { orderServicePricesFromRows } from '../queries/order-service-price-query.js';
import { calculatePickupFee } from './customer-service-charges.js';
import { orderLineUnitPrice, orderLineAmount } from './order-line-pricing.js';
import { normalizeRows } from '../queries/order-analysis/db-rows.js';
import { and, asc, desc, eq, sql } from 'drizzle-orm';
import { db } from './db.js';
import { PICKUP_CHECKLIST_ID } from './customer-service-charges.js';
import { normalizeAdminPickupSchedule } from './pickup-schedule.js';

import { fetchOrderAvailabilitySlot, syncOrderAvailability } from './order-availability-sync.js';
import { hasOrderMenuQuantityChanges, notificationWriteValues } from './order-notification.js';
function normalizeReceiverPhoneForSave(phone, receiver) {
  const digits = receiver?.replace(/\D/g, '');
  return digits && digits !== phone.replace(/\D/g, '') ? digits : null;
}

import {
  dandorakItem,
  dandorakOrderDetail,
  dandorakOrderHeader,
  dandorakQuoteDetail,
  dandorakQuoteHeader
} from '../queries/schema.js';
const normalizeItemSnapshotMap = (rows, itemIds) => {
  const itemByItemId = new Map();
  rows.forEach((row) => {
    const normalizedPrice = Number(row.price ?? Number.NaN);
    if (Number.isFinite(normalizedPrice)) {
      itemByItemId.set(row.id, {
        id: row.id,
        name: row.name,
        vegan: row.vegan,
        itemType: row.itemType,
        price: normalizedPrice
      });
    }
  });
  const missingItemIds = itemIds.filter((itemId) => !itemByItemId.has(itemId));
  if (missingItemIds.length) {
    throw new Error(`failed to resolve item snapshots for item ids: ${missingItemIds.join(', ')}`);
  }
  return itemByItemId;
};
async function fetchCurrentItemSnapshots(executor, itemIds) {
  const uniqueItemIds = [
    ...new Set(itemIds.map((itemId) => Math.trunc(itemId)).filter((itemId) => itemId > 0))
  ];
  if (!uniqueItemIds.length) {
    return new Map();
  }
  const rows = await executor
    .select({
      id: dandorakItem.id,
      name: dandorakItem.name,
      price: dandorakItem.price,
      itemType: dandorakItem.itemType,
      vegan: sql`exists(select 1 from dandorak_item_position p where p.item_id=${dandorakItem.id} and p.category_id=9)`
    })
    .from(dandorakItem)
    .where(sql`${dandorakItem.id} in (${sql.join(uniqueItemIds, sql`,`)})`)
    .for('share');
  return normalizeItemSnapshotMap(rows, uniqueItemIds);
}
async function createQuoteFromOrderDetail(executor, input) {
  const quoteDetails = input.details.map((detail, index) => {
    const lineAmount = detail.quantity * detail.unitPrice;
    return {
      sortOrder: index + 1,
      menuName: detail.menuName,
      quantity: detail.quantity,
      unitPrice: detail.unitPrice,
      lineAmount
    };
  });
  const totalAmount = quoteDetails.reduce((sum, detail) => sum + detail.lineAmount, 0);
  const discountAmount = 0;
  const finalAmount = totalAmount;
  const insertResult = await executor.insert(dandorakQuoteHeader).values({
    orderHeaderId: input.orderHeaderId,
    title: input.title,
    clientName: input.title,
    phone: input.phone,
    address: input.address,
    totalAmount,
    discountAmount,
    finalAmount,
    splitGroupNo: 1,
    splitLabel: null
  });
  const packet = Array.isArray(insertResult) ? insertResult[0] : insertResult;
  const quoteHeaderId = Number(packet.insertId ?? 0);
  if (!Number.isFinite(quoteHeaderId) || quoteHeaderId <= 0) {
    throw new Error('failed to resolve quote header id');
  }
  if (!quoteDetails.length) {
    return;
  }
  await executor.insert(dandorakQuoteDetail).values(
    quoteDetails.map((detail) => ({
      quoteHeaderId,
      sortOrder: detail.sortOrder,
      menuName: detail.menuName,
      quantity: detail.quantity,
      unitPrice: detail.unitPrice,
      lineAmount: detail.lineAmount
    }))
  );
}
async function updateOrderHeaderCoordinates({ headerId, latitude, longitude, address, roadAddress }) {
  const updatePayload = {
    latitude: String(latitude),
    longitude: String(longitude),
    updatedAt: new Date()
  };
  if (address !== void 0) {
    updatePayload.address = address;
  }
  if (roadAddress !== void 0) {
    updatePayload.roadaddress = roadAddress;
  }
  if (address !== void 0 || roadAddress !== void 0) {
    const [order] = await db
      .select({
        orderDate: sql`date_format(convert_tz(${dandorakOrderHeader.orderDate}, '+00:00', '+09:00'), '%Y-%m-%d')`,
        address: dandorakOrderHeader.address,
        roadaddress: dandorakOrderHeader.roadaddress
      })
      .from(dandorakOrderHeader)
      .where(eq(dandorakOrderHeader.id, headerId))
      .limit(1);
    const addressChanged =
      Boolean(order) &&
      ((address !== void 0 && address !== order.address) ||
        (roadAddress !== void 0 && roadAddress !== order.roadaddress));
    const notification = order && addressChanged ? notificationWriteValues(order.orderDate, 'UPDATE') : null;
    if (notification) Object.assign(updatePayload, notification);
  }
  await db
    .update(dandorakOrderHeader)
    .set(updatePayload)
    .where(and(eq(dandorakOrderHeader.id, headerId), eq(dandorakOrderHeader.cancelYn, 0)));
}
async function updateDeliveryMapOrderAssignment({ headerId, senderId, idx, departTime }) {
  const updatePayload = {};
  if (senderId !== void 0) {
    updatePayload.sender = senderId;
  }
  if (idx !== void 0) {
    updatePayload.idx = idx;
  }
  if (departTime !== void 0) {
    updatePayload.departTime = departTime;
  }
  if (!Object.keys(updatePayload).length) {
    return;
  }
  updatePayload.updatedAt = new Date();
  await db
    .update(dandorakOrderHeader)
    .set(updatePayload)
    .where(and(eq(dandorakOrderHeader.id, headerId), eq(dandorakOrderHeader.cancelYn, 0)));
}
async function updateDeliveryOrder({
  id,
  date,
  completeFlag,
  idx,
  title,
  sender,
  departTime,
  orderTime,
  receiver,
  remarks,
  checklistIds
}) {
  return db.transaction(async (tx) => {
    const previousAvailabilitySlot = await fetchOrderAvailabilitySlot(tx, id);
    const [currentOrder] = orderTime?.trim()
      ? []
      : await tx
          .select({
            orderDate: sql`date_format(convert_tz(${dandorakOrderHeader.orderDate}, '+00:00', '+09:00'), '%Y-%m-%d')`
          })
          .from(dandorakOrderHeader)
          .where(eq(dandorakOrderHeader.id, id))
          .limit(1);
    const notification = notificationWriteValues(
      orderTime?.trim() ? date : (currentOrder?.orderDate ?? date),
      'UPDATE'
    );
    const nextOrderDate =
      orderTime && orderTime.trim()
        ? sql`convert_tz(str_to_date(concat(${date}, ' ', ${orderTime}), '%Y-%m-%d %H%i'), '+09:00', '+00:00')`
        : void 0;
    const nextRemarks =
      remarks && remarks.trim().length > 0
        ? JSON.stringify({ remarks: remarks.trim(), checklist: checklistIds.map((id2) => String(id2)) })
        : checklistIds.length
          ? JSON.stringify({ remarks: '', checklist: checklistIds.map((id2) => String(id2)) })
          : null;
    await tx
      .update(dandorakOrderHeader)
      .set({
        completeFlag,
        idx,
        title,
        sender,
        departTime,
        receiver,
        remarks: nextRemarks,
        ...(nextOrderDate ? { orderDate: nextOrderDate } : {}),
        ...(notification ?? {}),
        updatedAt: new Date()
      })
      .where(and(eq(dandorakOrderHeader.id, id), eq(dandorakOrderHeader.cancelYn, 0)));
    await syncOrderAvailability(tx, id, previousAvailabilitySlot);
  });
}
async function updateOrderOfficePaymentYn(orderId, officePaymentYn) {
  await db
    .update(dandorakOrderHeader)
    .set({ officePaymentYn, updatedAt: new Date() })
    .where(and(eq(dandorakOrderHeader.id, orderId), eq(dandorakOrderHeader.cancelYn, 0)));
}
async function markOrderPrinted(orderId) {
  return db
    .update(dandorakOrderHeader)
    .set({
      printed: 1,
      updatedAt: new Date()
    })
    .where(and(eq(dandorakOrderHeader.id, orderId), eq(dandorakOrderHeader.cancelYn, 0)));
}
async function toggleOrderCancel(orderId, updatedBy = null) {
  return db.transaction(async (tx) => {
    const [current] = await tx
      .select({
        cancelYn: dandorakOrderHeader.cancelYn,
        orderDate: sql`date_format(convert_tz(${dandorakOrderHeader.orderDate}, '+00:00', '+09:00'), '%Y-%m-%d')`
      })
      .from(dandorakOrderHeader)
      .where(eq(dandorakOrderHeader.id, orderId))
      .limit(1);
    if (!current) return 0;
    const nextCancelYn = current.cancelYn === 1 ? 0 : 1;
    const notification = notificationWriteValues(current.orderDate, nextCancelYn === 1 ? 'CANCEL' : 'UPDATE');
    await tx
      .update(dandorakOrderHeader)
      .set({
        cancelYn: nextCancelYn,
        updatedAt: new Date(),
        updatedBy,
        ...(notification ?? {})
      })
      .where(eq(dandorakOrderHeader.id, orderId));
    await syncOrderAvailability(tx, orderId);
    return nextCancelYn;
  });
}
const defaultOrderPaymentRequest = () => ({
  paymentMethod: 'CARD_ONSITE',
  receiptType: 'NONE',
  cashReceiptPurpose: null,
  receiptIdentifierType: null,
  receiptIdentifier: null,
  cardNumberEncrypted: null,
  cardExpiryMonth: null,
  cardExpiryYear: null,
  cardHolderName: null,
  taxInvoiceBusinessNumber: null,
  taxInvoiceCompanyName: null,
  taxInvoiceCeoName: null,
  taxInvoiceAddress: null,
  taxInvoiceBusinessType: null,
  taxInvoiceBusinessItem: null,
  taxInvoiceEmail: null,
  paymentMemo: null,
  requestedAt: null
});
async function createOrder(payload) {
  const {
    orderDateTime,
    phone,
    title,
    address,
    roadAddress,
    detailedAddress,
    province = null,
    district = null,
    receiverPhone = null,
    latitude,
    longitude,
    remarks,
    checklistIds,
    productCount: productCountOverride = null,
    fulfillmentMethod,
    deliveryFee: initialDeliveryFee = null,
    pickupRequired = null,
    pickupFee = null,
    pickupFeeWaived = false,
    outdoorOption = null,
    createdBy = null,
    updatedBy = createdBy,
    channelNickname = null,
    paymentRequest = null,
    marketingResults = [],
    items: requestedItems
  } = payload;
  let items = requestedItems,
    deliveryFee = initialDeliveryFee;
  const resolvedPaymentRequest = paymentRequest ?? defaultOrderPaymentRequest();
  const productCount = productCountOverride ?? items.reduce((sum, item) => sum + item.quantity, 0);
  const checklist = checklistIds.map((id) => String(id));
  const hasOrderMetadata =
    pickupFeeWaived ||
    deliveryFee !== null ||
    pickupRequired !== null ||
    pickupFee !== null ||
    Boolean(outdoorOption);
  const remarksPayload =
    remarks && remarks.trim().length > 0
      ? { remarks: remarks.trim(), checklist }
      : checklist.length
        ? { remarks: '', checklist }
        : hasOrderMetadata
          ? { remarks: '', checklist }
          : null;
  if (remarksPayload && hasOrderMetadata) {
    Object.assign(remarksPayload, {
      ...(fulfillmentMethod ? { fulfillmentMethod } : {}),
      deliveryFee,
      pickupRequired: Boolean(pickupRequired),
      pickupFee,
      pickupFeeWaived,
      outdoorOption,
      ...(payload.serviceChargeMode ? { serviceChargesManual: payload.serviceChargeMode === 'MANUAL' } : {})
    });
  }
  const latitudeValue = latitude == null ? null : String(latitude);
  const longitudeValue = longitude == null ? null : String(longitude);
  const pickupSchedule = normalizeAdminPickupSchedule(
    payload.checklistIds.includes(PICKUP_CHECKLIST_ID),
    payload
  );
  return db.transaction(async (tx) => {
    items = payload.items;
    deliveryFee = payload.deliveryFee ?? deliveryFee;
    if (remarksPayload)
      Object.assign(remarksPayload, {
        deliveryFee,
        ...(payload.pickupFee !== void 0 ? { pickupFee: payload.pickupFee } : {})
      });
    const itemSnapshotByItemId = await fetchCurrentItemSnapshots(tx, [
      ...items.map((item) => item.itemId),
      ...(payload.serviceChargeMode === 'AUTO' ? [119, 91] : [])
    ]);

    if (payload.serviceChargeMode === 'AUTO' && deliveryFee !== null) {
      const prices = orderServicePricesFromRows([...itemSnapshotByItemId.values()]);
      const pickupQuantity = items.reduce(
        (sum, item) =>
          sum +
          (countsForPickup(item.itemId, itemSnapshotByItemId.get(item.itemId)?.itemType) ? item.quantity : 0),
        0
      );
      items = reconcileOrderServiceCharges(
        items,
        {
          servicePrices: prices,
          deliveryFee: fulfillmentMethod === 'STORE_PICKUP' ? 0 : deliveryFee,
          pickupRequired: !!pickupRequired,
          pickupQuantity,
          pickupFeeWaived
        },
        (itemId, quantity) => ({ itemId, quantity, menuName: itemSnapshotByItemId.get(itemId).name })
      );
      if (remarksPayload)
        Object.assign(remarksPayload, {
          pickupFee: calculatePickupFee({
            servicePrices: prices,
            deliveryFee: fulfillmentMethod === 'STORE_PICKUP' ? 0 : deliveryFee,
            pickupRequired: !!pickupRequired,
            productQuantity: pickupQuantity,
            pickupFeeWaived
          })
        });
    }
    const nextHeaderId = payload.headerId;
    if (!Number.isFinite(nextHeaderId) || nextHeaderId <= 0) {
      throw new Error('failed to resolve next order header id');
    }
    const now = new Date();
    const notification = notificationWriteValues(orderDateTime, 'CREATE', now);
    await tx.insert(dandorakOrderHeader).values({
      ...pickupSchedule,
      id: nextHeaderId,
      phone,
      title,
      address,
      roadaddress: roadAddress,
      detailedaddress: detailedAddress,
      province,
      district,
      receiverPhone: normalizeReceiverPhoneForSave(phone, receiverPhone),
      latitude: latitudeValue,
      longitude: longitudeValue,
      remarks: remarksPayload ? JSON.stringify(remarksPayload) : null,
      sender: null,
      receiver: null,
      departTime: null,
      productCount,
      orderDate: sql`convert_tz(str_to_date(${orderDateTime}, '%Y-%m-%dT%H:%i'), '+09:00', '+00:00')`,
      idx: null,
      completeFlag: '0',
      printed: 0,
      cancelYn: 0,
      createdAt: now,
      updatedAt: now,
      lastModifiedAt: now,
      createdBy: createdBy ?? phone,
      updatedBy: updatedBy ?? createdBy ?? phone,
      channelNickname,
      ...(notification ?? {})
    });
    if (items.length) {
      await tx.insert(dandorakOrderDetail).values(
        items.map((item) => ({
          headerId: nextHeaderId,
          itemId: item.itemId,
          menuName: itemSnapshotByItemId.get(item.itemId)?.name ?? item.menuName,
          unitPrice: orderLineUnitPrice(itemSnapshotByItemId.get(item.itemId)?.price, void 0),
          quantity: item.quantity
        }))
      );
    }
    await createQuoteFromOrderDetail(tx, {
      orderHeaderId: nextHeaderId,
      title,
      phone,
      address,
      details: items.map((item) => ({
        menuName: itemSnapshotByItemId.get(item.itemId)?.name ?? item.menuName,
        quantity: item.quantity,
        unitPrice: itemSnapshotByItemId.get(item.itemId)?.price ?? 0
      }))
    });
    await tx.execute(sql`
        insert into order_payment_request (
          order_id, payment_method, receipt_type, cash_receipt_purpose,
          receipt_identifier_type, receipt_identifier, card_number_encrypted,
          card_expiry_month, card_expiry_year, card_holder_name,
          tax_invoice_business_number, tax_invoice_company_name, tax_invoice_ceo_name,
          tax_invoice_address, tax_invoice_business_type, tax_invoice_business_item,
          tax_invoice_email, payment_memo, requested_at
        ) values (
          ${nextHeaderId}, ${resolvedPaymentRequest.paymentMethod}, ${resolvedPaymentRequest.receiptType},
          ${resolvedPaymentRequest.cashReceiptPurpose ?? null}, ${resolvedPaymentRequest.receiptIdentifierType ?? null},
          ${resolvedPaymentRequest.receiptIdentifier ?? null}, ${resolvedPaymentRequest.cardNumberEncrypted ?? null},
          ${resolvedPaymentRequest.cardExpiryMonth ?? null}, ${resolvedPaymentRequest.cardExpiryYear ?? null},
          ${resolvedPaymentRequest.cardHolderName ?? null}, ${resolvedPaymentRequest.taxInvoiceBusinessNumber ?? null},
          ${resolvedPaymentRequest.taxInvoiceCompanyName ?? null}, ${resolvedPaymentRequest.taxInvoiceCeoName ?? null},
          ${resolvedPaymentRequest.taxInvoiceAddress ?? null}, ${resolvedPaymentRequest.taxInvoiceBusinessType ?? null},
          ${resolvedPaymentRequest.taxInvoiceBusinessItem ?? null}, ${resolvedPaymentRequest.taxInvoiceEmail ?? null},
          ${resolvedPaymentRequest.paymentMemo ?? null}, ${resolvedPaymentRequest.requestedAt ?? null}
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
    for (const marketingResult of marketingResults) {
      await tx.execute(sql`
        insert into marketing_result (order_id, q_id, a_id, comment)
        values (${nextHeaderId}, ${marketingResult.qId}, ${marketingResult.aId}, ${marketingResult.comment ?? null})
      `);
    }
    await syncOrderAvailability(tx, nextHeaderId);

    return {
      headerId: nextHeaderId,
      totalAmount: items.reduce(
        (sum, item) => sum + item.quantity * itemSnapshotByItemId.get(item.itemId).price,
        0
      )
    };
  });
}
async function updateOrder(payload) {
  const {
    orderId,
    orderDateTime,
    phone,
    receiverPhone = null,
    title,
    address,
    roadAddress,
    detailedAddress,
    latitude,
    longitude,
    remarks,
    checklistIds,
    updatedBy = null,
    channelNickname,
    paymentRequest,
    items
  } = payload;
  const productCount =
    payload.productCount ??
    items.filter((item) => ![91, 119].includes(item.itemId)).reduce((sum, item) => sum + item.quantity, 0);
  const remarksPayload =
    remarks && remarks.trim().length > 0
      ? { remarks: remarks.trim(), checklist: checklistIds.map((id) => String(id)) }
      : checklistIds.length
        ? { remarks: '', checklist: checklistIds.map((id) => String(id)) }
        : null;
  const chargeRemarks =
    payload.deliveryFee !== void 0
      ? {
          remarks: remarks?.trim() ?? '',
          checklist: checklistIds.map(String),
          deliveryFee: payload.deliveryFee,
          pickupRequired: payload.pickupRequired ?? checklistIds.includes(PICKUP_CHECKLIST_ID),
          pickupFee: payload.pickupFee,
          pickupFeeWaived: payload.pickupFeeWaived ?? false
        }
      : remarksPayload;
  if (chargeRemarks && payload.pickupFeeWaived !== void 0)
    Object.assign(chargeRemarks, { pickupFeeWaived: payload.pickupFeeWaived });
  if (chargeRemarks && payload.serviceChargeMode)
    Object.assign(chargeRemarks, { serviceChargesManual: payload.serviceChargeMode === 'MANUAL' });
  const latitudeValue = latitude == null ? null : String(latitude);
  const longitudeValue = longitude == null ? null : String(longitude);
  const pickupSchedule = normalizeAdminPickupSchedule(
    payload.checklistIds.includes(PICKUP_CHECKLIST_ID),
    payload
  );
  return db.transaction(async (tx) => {
    const previousAvailabilitySlot = await fetchOrderAvailabilitySlot(tx, orderId);
    if (payload.deliveryFee === void 0 && chargeRemarks) {
      const [previous] = normalizeRows(
        await tx.execute(sql`select remarks from dandorak_order_header where id=${orderId} for update`)
      );
      try {
        const old = JSON.parse(String(previous?.remarks));
        for (const key of [
          'deliveryFee',
          'pickupFee',
          'pickupRequired',
          'pickupFeeWaived',
          'serviceChargesManual'
        ])
          if (
            old?.[key] !== void 0 &&
            (key !== 'pickupFeeWaived' || payload.pickupFeeWaived === void 0) &&
            (key !== 'serviceChargesManual' || payload.serviceChargeMode === void 0)
          )
            Object.assign(chargeRemarks, { [key]: old[key] });
      } catch {}
    }
    const itemSnapshotByItemId = await fetchCurrentItemSnapshots(
      tx,
      items.map((item) => item.itemId)
    );
    const existingDetails = await tx
      .select({
        id: dandorakOrderDetail.id,
        itemId: dandorakOrderDetail.itemId,
        unitPrice: dandorakOrderDetail.unitPrice,
        menuName: dandorakOrderDetail.menuName,
        quantity: dandorakOrderDetail.quantity
      })
      .from(dandorakOrderDetail)
      .where(eq(dandorakOrderDetail.headerId, orderId));
    const menuQuantityChanged = hasOrderMenuQuantityChanges(
      existingDetails.map((item) => ({ ...item, quantity: Number(item.quantity ?? 0) })),
      items
    );
    const notification = menuQuantityChanged ? notificationWriteValues(orderDateTime, 'UPDATE') : null;
    await tx
      .update(dandorakOrderHeader)
      .set({
        ...pickupSchedule,
        phone,
        receiverPhone: normalizeReceiverPhoneForSave(phone, receiverPhone),
        title,
        address,
        roadaddress: roadAddress,
        detailedaddress: detailedAddress,
        latitude: latitudeValue,
        longitude: longitudeValue,
        remarks: chargeRemarks ? JSON.stringify(chargeRemarks) : null,
        ...(payload.province ? { province: payload.province } : {}),
        ...(payload.district ? { district: payload.district } : {}),
        productCount,
        orderDate: sql`convert_tz(str_to_date(${orderDateTime}, '%Y-%m-%dT%H:%i'), '+09:00', '+00:00')`,
        lastModifiedAt: new Date(),
        updatedBy,
        ...(channelNickname !== void 0 ? { channelNickname } : {}),
        ...(notification ?? {})
      })
      .where(and(eq(dandorakOrderHeader.id, orderId), eq(dandorakOrderHeader.cancelYn, 0)));
    const existingByItemId = new Map(existingDetails.map((detail) => [detail.itemId, detail]));
    const incomingItemIds = new Set(items.map((item) => item.itemId));
    for (const item of items) {
      const existing = existingByItemId.get(item.itemId);
      if (existing) {
        await tx
          .update(dandorakOrderDetail)
          .set({
            menuName: existing.menuName ?? item.menuName,
            unitPrice: orderLineUnitPrice(itemSnapshotByItemId.get(item.itemId)?.price, existing.unitPrice),
            quantity: item.quantity
          })
          .where(
            and(
              eq(dandorakOrderDetail.id, existing.id),
              eq(dandorakOrderDetail.headerId, orderId),
              eq(dandorakOrderDetail.itemId, item.itemId)
            )
          );
      } else {
        await tx.insert(dandorakOrderDetail).values({
          headerId: orderId,
          itemId: item.itemId,
          menuName: itemSnapshotByItemId.get(item.itemId)?.name ?? item.menuName,
          unitPrice: orderLineUnitPrice(itemSnapshotByItemId.get(item.itemId)?.price, void 0),
          quantity: item.quantity
        });
      }
    }
    const deleteIds = existingDetails
      .filter((detail) => !incomingItemIds.has(detail.itemId))
      .map((detail) => detail.id);
    if (deleteIds.length) {
      for (const deleteId of deleteIds) {
        await tx
          .delete(dandorakOrderDetail)
          .where(and(eq(dandorakOrderDetail.id, deleteId), eq(dandorakOrderDetail.headerId, orderId)));
      }
    }
    const [paymentCountRows] = await tx.execute(sql`
      select count(*) as payment_count from order_payment_request where order_id = ${orderId}
    `);
    const paymentRequestCount = Number(paymentCountRows?.[0]?.payment_count ?? 0);
    const [existingPayment] = await tx.execute(sql`
      select id, card_number_encrypted
      from order_payment_request
      where order_id = ${orderId}
      order by id desc
      limit 1
    `);
    const existingPaymentRow = existingPayment?.[0];
    const cardNumberEncrypted =
      paymentRequest.paymentMethod === 'CARD_ONLINE'
        ? (paymentRequest.cardNumberEncrypted ?? existingPaymentRow?.card_number_encrypted ?? null)
        : null;
    // Preserve every payment row once the order is split.
    if (paymentRequestCount === 1 && existingPaymentRow) {
      await tx.execute(sql`
        update order_payment_request set
          payment_method = ${paymentRequest.paymentMethod},
          receipt_type = ${paymentRequest.receiptType},
          cash_receipt_purpose = ${paymentRequest.cashReceiptPurpose ?? null},
          receipt_identifier_type = ${paymentRequest.receiptIdentifierType ?? null},
          receipt_identifier = ${paymentRequest.receiptIdentifier ?? null},
          card_number_encrypted = ${cardNumberEncrypted},
          card_expiry_month = ${paymentRequest.cardExpiryMonth ?? null},
          card_expiry_year = ${paymentRequest.cardExpiryYear ?? null},
          card_holder_name = ${paymentRequest.cardHolderName ?? null},
          tax_invoice_business_number = ${paymentRequest.taxInvoiceBusinessNumber ?? null},
          tax_invoice_company_name = ${paymentRequest.taxInvoiceCompanyName ?? null},
          tax_invoice_ceo_name = ${paymentRequest.taxInvoiceCeoName ?? null},
          tax_invoice_address = ${paymentRequest.taxInvoiceAddress ?? null},
          tax_invoice_business_type = ${paymentRequest.taxInvoiceBusinessType ?? null},
          tax_invoice_business_item = ${paymentRequest.taxInvoiceBusinessItem ?? null},
          tax_invoice_email = ${paymentRequest.taxInvoiceEmail ?? null},
          payment_memo = ${paymentRequest.paymentMemo ?? null},
          requested_at = ${paymentRequest.requestedAt ?? null}
        where id = ${existingPaymentRow.id}
      `);
    } else if (paymentRequestCount === 0) {
      await tx.execute(sql`
        insert into order_payment_request (
          order_id, payment_method, receipt_type, cash_receipt_purpose,
          receipt_identifier_type, receipt_identifier, card_number_encrypted,
          card_expiry_month, card_expiry_year, card_holder_name,
          tax_invoice_business_number, tax_invoice_company_name, tax_invoice_ceo_name,
          tax_invoice_address, tax_invoice_business_type, tax_invoice_business_item,
          tax_invoice_email, payment_memo, requested_at
        ) values (
          ${orderId}, ${paymentRequest.paymentMethod}, ${paymentRequest.receiptType},
          ${paymentRequest.cashReceiptPurpose ?? null}, ${paymentRequest.receiptIdentifierType ?? null},
          ${paymentRequest.receiptIdentifier ?? null}, ${cardNumberEncrypted},
          ${paymentRequest.cardExpiryMonth ?? null}, ${paymentRequest.cardExpiryYear ?? null},
          ${paymentRequest.cardHolderName ?? null}, ${paymentRequest.taxInvoiceBusinessNumber ?? null},
          ${paymentRequest.taxInvoiceCompanyName ?? null}, ${paymentRequest.taxInvoiceCeoName ?? null},
          ${paymentRequest.taxInvoiceAddress ?? null}, ${paymentRequest.taxInvoiceBusinessType ?? null},
          ${paymentRequest.taxInvoiceBusinessItem ?? null}, ${paymentRequest.taxInvoiceEmail ?? null},
          ${paymentRequest.paymentMemo ?? null}, ${paymentRequest.requestedAt ?? null}
        )
      `);
    }
    const quoteHeaders = await tx
      .select({
        id: dandorakQuoteHeader.id,
        isEdited: dandorakQuoteHeader.isEdited
      })
      .from(dandorakQuoteHeader)
      .where(eq(dandorakQuoteHeader.orderHeaderId, orderId))
      .orderBy(sql`${dandorakQuoteHeader.splitGroupNo} asc`, sql`${dandorakQuoteHeader.id} asc`);
    const editedQuoteHeader = quoteHeaders.find((quoteHeader2) => quoteHeader2.isEdited === 1) ?? null;
    const quoteHeader = quoteHeaders[0] ?? null;
    let quoteAutoUpdated = false;
    if (quoteHeader && !editedQuoteHeader) {
      const orderDetails = await tx
        .select({
          menuName: dandorakOrderDetail.menuName,
          quantity: dandorakOrderDetail.quantity,
          unitPrice: sql`coalesce(${dandorakOrderDetail.unitPrice}, 0)`
        })
        .from(dandorakOrderDetail)
        .where(eq(dandorakOrderDetail.headerId, orderId))
        .orderBy(sql`${dandorakOrderDetail.id} asc`);
      await tx.delete(dandorakQuoteDetail).where(eq(dandorakQuoteDetail.quoteHeaderId, quoteHeader.id));
      if (orderDetails.length) {
        await tx.insert(dandorakQuoteDetail).values(
          orderDetails.map((detail, index) => ({
            quoteHeaderId: quoteHeader.id,
            sortOrder: index + 1,
            menuName: detail.menuName ?? '',
            quantity: detail.quantity,
            unitPrice: detail.unitPrice,
            lineAmount: orderLineAmount(Number(detail.quantity), detail.unitPrice)
          }))
        );
      }
      const totalAmount = orderDetails.reduce(
        (sum, detail) => sum + orderLineAmount(Number(detail.quantity), detail.unitPrice),
        0
      );
      await tx
        .update(dandorakQuoteHeader)
        .set({
          totalAmount,
          finalAmount: totalAmount,
          updatedAt: new Date()
        })
        .where(eq(dandorakQuoteHeader.id, quoteHeader.id));
      quoteAutoUpdated = true;
    }
    await syncOrderAvailability(tx, orderId, previousAvailabilitySlot);
    return {
      orderId,
      menuQuantityChanged,
      quoteId: editedQuoteHeader?.id ?? quoteHeader?.id ?? null,
      quoteFound: quoteHeaders.length > 0,
      quoteEdited: Boolean(editedQuoteHeader),
      quoteAutoUpdated,
      paymentRequestCount
    };
  });
}
export {
  createOrder,
  markOrderPrinted,
  toggleOrderCancel,
  updateDeliveryMapOrderAssignment,
  updateDeliveryOrder,
  updateOrder,
  updateOrderHeaderCoordinates,
  updateOrderOfficePaymentYn
};
