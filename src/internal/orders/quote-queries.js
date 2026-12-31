// Adapted from dandorak_web e8514ac, lib/quote-queries.ts
import { eq, sql } from 'drizzle-orm';
import { db } from './db.js';
import {
  dandorakOrderDetail,
  dandorakOrderHeader,
  dandorakQuoteDetail,
  dandorakQuoteHeader
} from '../queries/schema.js';
async function createQuoteByOrderHeaderId(orderHeaderId) {
  const quoteHeaderId = await db.transaction(async (tx) => {
    const [orderHeader] = await tx
      .select({
        id: dandorakOrderHeader.id,
        title: dandorakOrderHeader.title,
        phone: dandorakOrderHeader.phone,
        address: dandorakOrderHeader.address
      })
      .from(dandorakOrderHeader)
      .where(eq(dandorakOrderHeader.id, orderHeaderId))
      .limit(1);
    if (!orderHeader) {
      throw new Error('order_not_found');
    }
    const [splitRow] = await tx
      .select({ maxSplitGroupNo: sql`coalesce(max(${dandorakQuoteHeader.splitGroupNo}), 0)` })
      .from(dandorakQuoteHeader)
      .where(eq(dandorakQuoteHeader.orderHeaderId, orderHeaderId));
    const nextSplitGroupNo = Number(splitRow?.maxSplitGroupNo ?? 0) + 1;
    const orderDetails = await tx
      .select({
        menuName: dandorakOrderDetail.menuName,
        quantity: dandorakOrderDetail.quantity,
        unitPrice: dandorakOrderDetail.unitPrice,
        sortOrder: sql`row_number() over (order by ${dandorakOrderDetail.id} asc)`
      })
      .from(dandorakOrderDetail)
      .where(eq(dandorakOrderDetail.headerId, orderHeaderId))
      .orderBy(dandorakOrderDetail.id);
    const details = orderDetails.map((detail) => {
      const quantity = Math.max(1, Number(detail.quantity ?? 1));
      const unitPrice = Number(detail.unitPrice ?? 0);
      return {
        sortOrder: detail.sortOrder,
        menuName: detail.menuName ?? '-',
        quantity,
        unitPrice,
        lineAmount: quantity * unitPrice
      };
    });
    const totalAmount = details.reduce((sum, detail) => sum + detail.lineAmount, 0);
    const discountAmount = 0;
    const finalAmount = totalAmount;
    const insertResult = await tx.insert(dandorakQuoteHeader).values({
      orderHeaderId,
      title: orderHeader.title,
      clientName: orderHeader.title,
      phone: orderHeader.phone,
      address: orderHeader.address,
      totalAmount,
      discountAmount,
      finalAmount,
      splitGroupNo: nextSplitGroupNo,
      splitLabel: null,
      memo: null
    });
    const packet = Array.isArray(insertResult) ? insertResult[0] : insertResult;
    const quoteHeaderId2 = Number(packet.insertId ?? 0);
    if (!Number.isFinite(quoteHeaderId2) || quoteHeaderId2 <= 0) {
      throw new Error('quote_create_failed');
    }
    if (details.length > 0) {
      await tx.insert(dandorakQuoteDetail).values(
        details.map((detail) => ({
          quoteHeaderId: quoteHeaderId2,
          sortOrder: detail.sortOrder,
          menuName: detail.menuName,
          quantity: detail.quantity,
          unitPrice: detail.unitPrice,
          lineAmount: detail.lineAmount
        }))
      );
    }
    return quoteHeaderId2;
  });
  return { quoteId: quoteHeaderId };
}
async function deleteQuote(quoteId) {
  return db.transaction(async (tx) => {
    const [quote] = await tx
      .select({ id: dandorakQuoteHeader.id })
      .from(dandorakQuoteHeader)
      .where(eq(dandorakQuoteHeader.id, quoteId))
      .for('update');
    if (!quote) return false;
    await tx.delete(dandorakQuoteDetail).where(eq(dandorakQuoteDetail.quoteHeaderId, quoteId));
    await tx.delete(dandorakQuoteHeader).where(eq(dandorakQuoteHeader.id, quoteId));
    return true;
  });
}
async function updateQuote(payload) {
  const totalAmount = payload.details.reduce((sum, detail) => sum + detail.quantity * detail.unit_price, 0);
  const discountAmount = payload.discount_amount;
  const finalAmount = totalAmount - discountAmount;
  await db.transaction(async (tx) => {
    const [header] = await tx
      .select({
        id: dandorakQuoteHeader.id,
        title: dandorakQuoteHeader.title,
        clientName: dandorakQuoteHeader.clientName,
        phone: dandorakQuoteHeader.phone,
        address: dandorakQuoteHeader.address,
        totalAmount: dandorakQuoteHeader.totalAmount,
        discountAmount: dandorakQuoteHeader.discountAmount,
        finalAmount: dandorakQuoteHeader.finalAmount,
        memo: dandorakQuoteHeader.memo,
        firstEditedAt: dandorakQuoteHeader.firstEditedAt
      })
      .from(dandorakQuoteHeader)
      .where(eq(dandorakQuoteHeader.id, payload.quote_id))
      .limit(1);
    if (!header) {
      throw new Error('quote_not_found');
    }
    const currentDetails = await tx
      .select({
        menuName: dandorakQuoteDetail.menuName,
        quantity: dandorakQuoteDetail.quantity,
        unitPrice: dandorakQuoteDetail.unitPrice,
        sortOrder: dandorakQuoteDetail.sortOrder,
        memo: dandorakQuoteDetail.memo
      })
      .from(dandorakQuoteDetail)
      .where(eq(dandorakQuoteDetail.quoteHeaderId, payload.quote_id))
      .orderBy(dandorakQuoteDetail.sortOrder, dandorakQuoteDetail.id);
    const isDetailChanged =
      currentDetails.length !== payload.details.length ||
      currentDetails.some((detail, index) => {
        const nextDetail = payload.details[index];
        return (
          !nextDetail ||
          detail.menuName !== nextDetail.menu_name ||
          detail.quantity !== nextDetail.quantity ||
          detail.unitPrice !== nextDetail.unit_price ||
          detail.sortOrder !== nextDetail.sort_order ||
          (detail.memo ?? null) !== (nextDetail.memo ?? null)
        );
      });
    const now = new Date();
    const isTrackedFieldChanged =
      header.title !== payload.title ||
      header.clientName !== payload.client_name ||
      header.phone !== payload.phone ||
      header.address !== payload.address ||
      header.totalAmount !== totalAmount ||
      header.discountAmount !== discountAmount ||
      header.finalAmount !== finalAmount ||
      header.memo !== payload.memo ||
      isDetailChanged;
    const shouldUpdateHeader =
      header.title !== payload.title ||
      header.clientName !== payload.client_name ||
      header.phone !== payload.phone ||
      header.address !== payload.address ||
      header.totalAmount !== totalAmount ||
      header.discountAmount !== discountAmount ||
      header.finalAmount !== finalAmount ||
      header.memo !== payload.memo ||
      isTrackedFieldChanged;
    if (shouldUpdateHeader) {
      await tx
        .update(dandorakQuoteHeader)
        .set({
          title: payload.title,
          clientName: payload.client_name,
          phone: payload.phone,
          address: payload.address,
          totalAmount,
          discountAmount,
          finalAmount,
          memo: payload.memo,
          ...(isTrackedFieldChanged
            ? {
                isEdited: 1,
                firstEditedAt: header.firstEditedAt ?? now,
                lastEditedAt: now
              }
            : {})
        })
        .where(eq(dandorakQuoteHeader.id, payload.quote_id));
    }
    await tx.delete(dandorakQuoteDetail).where(eq(dandorakQuoteDetail.quoteHeaderId, payload.quote_id));
    if (payload.details.length > 0) {
      await tx.insert(dandorakQuoteDetail).values(
        payload.details.map((detail) => ({
          quoteHeaderId: payload.quote_id,
          menuName: detail.menu_name,
          quantity: detail.quantity,
          unitPrice: detail.unit_price,
          lineAmount: detail.quantity * detail.unit_price,
          sortOrder: detail.sort_order,
          memo: detail.memo ?? null
        }))
      );
    }
  });
}
export { createQuoteByOrderHeaderId, deleteQuote, updateQuote };
