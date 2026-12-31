// Adapted from dandorak_web e8514ac, lib/payment-request-queries.ts
import { sql } from 'drizzle-orm';
import { db } from './db.js';
const typeCondition = (type) => {
  if (type === 'TAX_INVOICE') return sql`payment.receipt_type = 'TAX_INVOICE'`;
  if (type === 'CASH_RECEIPT') return sql`payment.receipt_type = 'CASH_RECEIPT'`;
  if (type === 'BANK_NONE')
    return sql`payment.payment_method = 'BANK_TRANSFER' and payment.receipt_type = 'NONE'`;
  if (type === 'CARD_ONSITE') return sql`payment.payment_method = 'CARD_ONSITE'`;
  return sql`payment.payment_method = 'CARD_ONLINE'`;
};
async function fetchPaymentRequests(params) {
  if (
    !params.types.length ||
    !params.completed.length ||
    !params.taxCompleted.length ||
    !params.officePayment.length
  )
    return [];
  const dateCondition =
    params.dateField === 'requested'
      ? sql`(
        date(payment.requested_at) between ${params.startDate} and ${params.endDate}
        or (
          payment.requested_at is null
          and date(convert_tz(header.order_date, '+00:00', '+09:00')) between ${params.startDate} and ${params.endDate}
        )
      )`
      : sql`date(convert_tz(header.order_date, '+00:00', '+09:00')) between ${params.startDate} and ${params.endDate}`;
  const typesCondition = sql`(${sql.join(params.types.map(typeCondition), sql` or `)})`;
  const [rows] = await db.execute(sql`
    select
      payment.id as paymentRequestId,
      header.id as orderId,
      date_format(convert_tz(header.order_date, '+00:00', '+09:00'), '%Y-%m-%d %H:%i') as orderDate,
      header.title,
      header.phone,
      header.channel_nickname as channelNickname,
      payment.payment_method as paymentMethod,
      payment.receipt_type as receiptType,
      coalesce(client.tax_invoice_settle_type, 1) as taxInvoiceSettleType,
      coalesce(client.payment_settle_type, 1) as paymentSettleType,
      coalesce((
        select sum(detail.quantity * coalesce(detail.unit_price, item.price, 0))
        from dandorak_order_detail detail
        left join dandorak_item item on item.id = detail.item_id
        where detail.header_id = header.id
      ), 0) as orderTotalAmount,
      coalesce((
        select sum(quote.final_amount)
        from dandorak_quote_header quote
        where quote.order_header_id = header.id
      ), 0) as quoteTotalAmount,
      date_format(payment.requested_at, '%Y-%m-%d %H:%i') as requestedAt,
      header.office_payment_yn as officePaymentYn,
      (select min(payment_status.completed_yn) from order_payment_request payment_status where payment_status.order_id = header.id) as completedYn,
      (select min(case when tax_status.receipt_type in ('TAX_INVOICE', 'CASH_RECEIPT') then tax_status.tax_completed_yn else 1 end) from order_payment_request tax_status where tax_status.order_id = header.id) as taxCompletedYn,
      (select count(*) from order_payment_request tax_count where tax_count.order_id = header.id and tax_count.receipt_type in ('TAX_INVOICE', 'CASH_RECEIPT')) as taxApplicableCount,
      (select count(*) from order_payment_request payment_count where payment_count.order_id = header.id) as paymentRequestCount
    from order_payment_request payment
    inner join dandorak_order_header header on header.id = payment.order_id
    left join (
      select replace(replace(replace(phone, '-', ''), ' ', ''), '.', '') as normalized_phone,
        max(tax_invoice_settle_type) as tax_invoice_settle_type,
        max(payment_settle_type) as payment_settle_type
      from dandorak_client
      group by normalized_phone
    ) client on client.normalized_phone = replace(replace(replace(header.phone, '-', ''), ' ', ''), '.', '')
    where header.cancel_yn = 0
      and ${dateCondition}
      and ${typesCondition}
      and (select min(payment_status.completed_yn) from order_payment_request payment_status where payment_status.order_id = header.id)
        in (${sql.join(
          params.completed.map((value) => sql`${value}`),
          sql`, `
        )})
      and (select min(case when tax_status.receipt_type in ('TAX_INVOICE', 'CASH_RECEIPT') then tax_status.tax_completed_yn else 1 end) from order_payment_request tax_status where tax_status.order_id = header.id)
        in (${sql.join(
          params.taxCompleted.map((value) => sql`${value}`),
          sql`, `
        )})
      and header.office_payment_yn in (${sql.join(
        params.officePayment.map((value) => sql`${value}`),
        sql`, `
      )})
      ${params.includeMonthlyTax ? sql`` : sql`and coalesce(client.tax_invoice_settle_type, 1) <> 2`}
      ${params.includeMonthlyPayment ? sql`` : sql`and coalesce(client.payment_settle_type, 1) <> 2`}
    order by coalesce(payment.requested_at, header.order_date) desc, payment.id desc
    limit 500
  `);
  const uniqueOrders = new Map();
  for (const row of rows ?? [])
    if (!uniqueOrders.has(Number(row.orderId))) uniqueOrders.set(Number(row.orderId), row);
  return Array.from(uniqueOrders.values()).map((row) => ({
    ...row,
    orderTotalAmount: Number(row.orderTotalAmount ?? 0),
    quoteTotalAmount: Number(row.quoteTotalAmount ?? 0),
    officePaymentYn: Boolean(row.officePaymentYn),
    completedYn: Boolean(row.completedYn),
    taxCompletedYn: Boolean(row.taxCompletedYn),
    taxApplicableCount: Number(row.taxApplicableCount ?? 0),
    paymentRequestCount: Number(row.paymentRequestCount ?? 0),
    taxInvoiceSettleType: Number(row.taxInvoiceSettleType ?? 1),
    paymentSettleType: Number(row.paymentSettleType ?? 1)
  }));
}
async function fetchMonthlyPaymentRequests(orderId) {
  const [rows] = await db.execute(sql`
    select payment.id as paymentRequestId, header.id as orderId,
      date_format(convert_tz(header.order_date, '+00:00', '+09:00'), '%Y-%m-%d %H:%i') as orderDate,
      coalesce((
        select sum(detail.quantity * coalesce(detail.unit_price, item.price, 0))
        from dandorak_order_detail detail
        left join dandorak_item item on item.id = detail.item_id
        where detail.header_id = header.id
      ), 0) as orderTotalAmount,
      payment.payment_method as paymentMethod, payment.receipt_type as receiptType,
      payment.completed_yn as completedYn, payment.tax_completed_yn as taxCompletedYn,
      payment.card_number_encrypted as cardNumberEncrypted,
      payment.card_expiry_month as cardExpiryMonth, payment.card_expiry_year as cardExpiryYear,
      payment.tax_invoice_business_number as taxInvoiceBusinessNumber,
      payment.tax_invoice_company_name as taxInvoiceCompanyName
    from order_payment_request payment
    inner join dandorak_order_header header on header.id = payment.order_id
    inner join dandorak_order_header selected_header on selected_header.id = ${orderId}
    where header.cancel_yn = 0
      and replace(replace(replace(header.phone, '-', ''), ' ', ''), '.', '') = replace(replace(replace(selected_header.phone, '-', ''), ' ', ''), '.', '')
      and date_format(convert_tz(header.order_date, '+00:00', '+09:00'), '%Y-%m') = date_format(convert_tz(selected_header.order_date, '+00:00', '+09:00'), '%Y-%m')
    order by header.order_date asc, payment.id asc
  `);
  return (rows ?? []).map((row) => {
    const encrypted = row.cardNumberEncrypted == null ? null : String(row.cardNumberEncrypted);
    return {
      paymentRequestId: Number(row.paymentRequestId),
      orderId: Number(row.orderId),
      orderDate: String(row.orderDate ?? ''),
      orderTotalAmount: Number(row.orderTotalAmount ?? 0),
      paymentMethod: String(row.paymentMethod ?? ''),
      receiptType: String(row.receiptType ?? ''),
      completedYn: Boolean(row.completedYn),
      taxCompletedYn: Boolean(row.taxCompletedYn),
      cardNumberEncrypted: envelope(encrypted),
      cardExpiryMonth: row.cardExpiryMonth == null ? null : Number(row.cardExpiryMonth),
      cardExpiryYear: row.cardExpiryYear == null ? null : Number(row.cardExpiryYear),
      taxInvoiceBusinessNumber:
        row.taxInvoiceBusinessNumber == null ? null : String(row.taxInvoiceBusinessNumber),
      taxInvoiceCompanyName: row.taxInvoiceCompanyName == null ? null : String(row.taxInvoiceCompanyName)
    };
  });
}
async function paymentDetails(id, byOrder = false) {
  const [rows] = await db.execute(sql`
    select
      id as paymentRequestId, order_id as orderId,
      payment_method as paymentMethod, receipt_type as receiptType,
      cash_receipt_purpose as cashReceiptPurpose,
      receipt_identifier_type as receiptIdentifierType,
      receipt_identifier as receiptIdentifier,
      card_number_encrypted as cardNumberEncrypted,
      card_expiry_month as cardExpiryMonth, card_expiry_year as cardExpiryYear,
      card_holder_name as cardHolderName,
      tax_invoice_business_number as taxInvoiceBusinessNumber,
      tax_invoice_company_name as taxInvoiceCompanyName,
      tax_invoice_ceo_name as taxInvoiceCeoName,
      tax_invoice_address as taxInvoiceAddress,
      tax_invoice_business_type as taxInvoiceBusinessType,
      tax_invoice_business_item as taxInvoiceBusinessItem,
      tax_invoice_email as taxInvoiceEmail,
      payment_memo as paymentMemo,
      date_format(requested_at, '%Y-%m-%d %H:%i') as requestedAt,
      completed_yn as completedYn,
      tax_completed_yn as taxCompletedYn,
      date_format(created_at, '%Y-%m-%d %H:%i') as createdAt,
      date_format(updated_at, '%Y-%m-%d %H:%i') as updatedAt
    from order_payment_request
    where ${byOrder ? sql`order_id` : sql`id`} = ${id} order by id
  `);
  return rows.map((r) => ({
    ...r,
    cardNumberEncrypted: envelope(r.cardNumberEncrypted),
    hasStoredCard: !!r.cardNumberEncrypted,
    completedYn: !!r.completedYn,
    taxCompletedYn: !!r.taxCompletedYn
  }));
}
function envelope(v) {
  return typeof v === 'string' && v.startsWith('aes-256-gcm:') ? v : null;
}
async function addPaymentRequest(orderId, payment) {
  const [orderRows] = await db.execute(sql`
    select id from dandorak_order_header where id = ${orderId} and cancel_yn = 0 limit 1
  `);
  if (!orderRows?.length) return null;
  const [result] = await db.execute(sql`
    insert into order_payment_request (
      order_id, payment_method, receipt_type, cash_receipt_purpose,
      receipt_identifier_type, receipt_identifier, card_number_encrypted,
      card_expiry_month, card_expiry_year, card_holder_name,
      tax_invoice_business_number, tax_invoice_company_name, tax_invoice_ceo_name,
      tax_invoice_address, tax_invoice_business_type, tax_invoice_business_item,
      tax_invoice_email, payment_memo, requested_at
    ) values (
      ${orderId}, ${payment.paymentMethod}, ${payment.receiptType}, ${payment.cashReceiptPurpose},
      ${payment.receiptIdentifierType}, ${payment.receiptIdentifier}, ${payment.cardNumberEncrypted},
      ${payment.cardExpiryMonth}, ${payment.cardExpiryYear}, ${payment.cardHolderName},
      ${payment.taxInvoiceBusinessNumber}, ${payment.taxInvoiceCompanyName}, ${payment.taxInvoiceCeoName},
      ${payment.taxInvoiceAddress}, ${payment.taxInvoiceBusinessType}, ${payment.taxInvoiceBusinessItem},
      ${payment.taxInvoiceEmail}, ${payment.paymentMemo}, ${payment.requestedAt}
    )
  `);
  return Number(result?.insertId ?? 0) || null;
}
async function deletePaymentRequest(id, orderId) {
  await db.execute(sql`delete from order_payment_request where id = ${id} and order_id = ${orderId}`);
}
async function updatePaymentRequestCompleted(id, completed) {
  await db.execute(sql`
    update order_payment_request
    set completed_yn = ${completed ? 1 : 0}
    where id = ${id}
  `);
}
async function updatePaymentRequestTaxCompleted(id, completed) {
  await db.execute(sql`
    update order_payment_request
    set tax_completed_yn = ${completed ? 1 : 0}
    where id = ${id} and receipt_type in ('TAX_INVOICE', 'CASH_RECEIPT')
  `);
}
export {
  addPaymentRequest,
  deletePaymentRequest,
  fetchMonthlyPaymentRequests,
  fetchPaymentRequests,
  paymentDetails,
  updatePaymentRequestCompleted,
  updatePaymentRequestTaxCompleted
};
