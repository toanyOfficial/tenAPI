// Adapted from dandorak_web e8514ac, lib/tax-invoice-export-queries.ts
import { sql } from 'drizzle-orm';
import { db } from '../orders/db.js';
async function fetchTaxInvoiceSources(orderIds) {
  const [rows] = await db.execute(sql`
    select p.id as paymentRequestId, h.id as orderId,
      date_format(convert_tz(h.order_date, '+00:00', '+09:00'), '%Y-%m-%d') as orderDate,
      date_format(p.requested_at, '%Y-%m-%d') as requestedDate,
      coalesce((select max(c.tax_invoice_settle_type) from dandorak_client c
        where replace(replace(replace(c.phone, '-', ''), ' ', ''), '.', '') = replace(replace(replace(h.phone, '-', ''), ' ', ''), '.', '')), 1) as settleType,
      (select count(*) from order_payment_request other where other.order_id = h.id) as paymentCount,
      (select sum(q.final_amount) from dandorak_quote_header q where q.order_header_id = h.id) as quoteAmount,
      p.tax_invoice_business_number as businessNumber, p.tax_invoice_company_name as companyName,
      p.tax_invoice_ceo_name as ceoName, p.tax_invoice_address as address,
      p.tax_invoice_business_type as businessType, p.tax_invoice_business_item as businessItem,
      p.tax_invoice_email as email
    from order_payment_request p inner join dandorak_order_header h on h.id = p.order_id
    where h.cancel_yn = 0 and h.id in (${sql.join(
      orderIds.map((id) => sql`${id}`),
      sql`, `
    )})
      and p.receipt_type = 'TAX_INVOICE' and p.tax_completed_yn = 0
    order by h.order_date, h.id, p.id
  `);
  const text = (value) => String(value ?? '').trim();
  return rows.map((row) => ({
    paymentRequestId: Number(row.paymentRequestId),
    orderId: Number(row.orderId),
    orderDate: text(row.orderDate),
    requestedDate: text(row.requestedDate) || null,
    monthly: Number(row.settleType) === 2,
    split: Number(row.paymentCount) > 1,
    quoteAmount: Number(row.quoteAmount ?? 0),
    businessNumber: text(row.businessNumber).replace(/[-\s]/g, ''),
    companyName: text(row.companyName),
    ceoName: text(row.ceoName),
    address: text(row.address),
    businessType: text(row.businessType),
    businessItem: text(row.businessItem),
    email: text(row.email)
  }));
}
export { fetchTaxInvoiceSources };
