// Adapted from dandorak_web e8514ac, lib/payment-management-upload-service.ts
import { sql } from 'drizzle-orm';
const PaymentUploadApplyError = class extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
    this.name = 'PaymentUploadApplyError';
  }
  code;
  status;
};
const readAffectedRows = (result) => {
  const packet = Array.isArray(result) ? result[0] : result;
  return Number(packet?.affectedRows ?? 0);
};
const countPaymentMapRows = async (executor) => {
  const result = await executor.execute(sql`select count(*) as count from dandorak_payment_order_map`);
  const row = result[0][0];
  const count = Number(row?.count ?? 0);
  return Number.isFinite(count) ? count : 0;
};
const chunkRows = (rows, chunkSize = 500) => {
  const chunks = [];
  for (let index = 0; index < rows.length; index += chunkSize) {
    chunks.push(rows.slice(index, index + chunkSize));
  }
  return chunks;
};
const sqlValue = (value) => sql`${value}`;
const insertCardRows = async (executor, rows) => {
  let affectedRows = 0;
  for (const chunk of chunkRows(rows)) {
    const result = await executor.execute(sql`
      insert into card_approval_details
        (external_id, transaction_type, transaction_date, transaction_time, card_company, card_number, approval_no, approval_amount, status, cancel_yn)
      values ${sql.join(
        chunk.map(
          (row) => sql`(
        ${row.externalId},
        ${row.data.transaction_type},
        ${row.data.transaction_date},
        ${row.data.transaction_time},
        ${row.data.card_company},
        ${row.data.card_number},
        ${row.data.approval_no},
        ${row.data.approval_amount},
        ${'initial'},
        ${row.cancelYn ? 1 : 0}
      )`
        ),
        sql`, `
      )}
    `);
    affectedRows += readAffectedRows(result);
  }
  return affectedRows;
};
const TAX_INSERT_COLUMNS = [
  'external_id',
  'write_date',
  'approval_no',
  'issue_date',
  'transmit_date',
  'item_date',
  'total_amount',
  'supply_amount',
  'tax_amount',
  'invoice_category',
  'invoice_type',
  'issue_type',
  'receipt_claim_type',
  'supplier_biz_no',
  'supplier_branch_no',
  'supplier_company_name',
  'supplier_ceo_name',
  'supplier_address',
  'supplier_email',
  'customer_biz_no',
  'customer_branch_no',
  'customer_company_name',
  'customer_ceo_name',
  'customer_address',
  'customer_email1',
  'customer_email2',
  'item_name',
  'item_spec',
  'item_qty',
  'item_unit_price',
  'item_supply_amount',
  'item_tax_amount',
  'item_remark',
  'remark',
  'status',
  'cancel_yn'
];
const getActualTaxData = (row) => {
  if (row?.data && typeof row.data === 'object') return row.data;
  return row;
};
const validateTaxInsertRequiredColumns = (taxData) => {
  const requiredColumns = ['approval_no', 'write_date', 'total_amount'];
  const missingColumns = requiredColumns.filter((column) => {
    const value = taxData[column];
    return value === void 0 || value === null || value === '';
  });
  if (missingColumns.length > 0) {
    throw new PaymentUploadApplyError(
      'PREVIEW_HAS_ERRORS',
      `세금계산서 insert 필수 컬럼 누락: ${missingColumns.join(', ')}`,
      400
    );
  }
};
const normalizeDecimal = (value, fieldName, approvalNo) => {
  if (value === void 0 || value === null) return null;
  if (typeof value === 'number') {
    if (!Number.isFinite(value))
      throw new PaymentUploadApplyError(
        'PREVIEW_HAS_ERRORS',
        `${fieldName} 숫자 변환 실패: approval_no=${approvalNo ?? 'unknown'}`,
        400
      );
    return value;
  }
  if (typeof value === 'string') {
    const normalized = value.replace(/,/g, '').trim();
    if (!normalized) return null;
    const numeric = Number(normalized);
    if (!Number.isFinite(numeric))
      throw new PaymentUploadApplyError(
        'PREVIEW_HAS_ERRORS',
        `${fieldName} 숫자 변환 실패: approval_no=${approvalNo ?? 'unknown'}`,
        400
      );
    return numeric;
  }
  throw new PaymentUploadApplyError(
    'PREVIEW_HAS_ERRORS',
    `${fieldName} 숫자 변환 실패: approval_no=${approvalNo ?? 'unknown'}`,
    400
  );
};
const buildTaxInsertPayload = (row) => {
  const source = getActualTaxData(row);
  const approvalNo = source.approval_no ?? null;
  const totalAmount = normalizeDecimal(source.total_amount, '합계금액', approvalNo);
  const payload = {
    external_id: row.externalId ?? null,
    write_date: source.write_date ?? null,
    approval_no: approvalNo,
    issue_date: source.issue_date ?? null,
    transmit_date: source.transmit_date ?? null,
    item_date: source.item_date ?? null,
    total_amount: totalAmount,
    supply_amount: normalizeDecimal(source.supply_amount, '공급가액', approvalNo),
    tax_amount: normalizeDecimal(source.tax_amount, '세액', approvalNo),
    invoice_category: source.invoice_category ?? null,
    invoice_type: source.invoice_type ?? null,
    issue_type: source.issue_type ?? null,
    receipt_claim_type: source.receipt_claim_type ?? null,
    supplier_biz_no: source.supplier_biz_no ?? null,
    supplier_branch_no: source.supplier_branch_no ?? null,
    supplier_company_name: source.supplier_company_name ?? null,
    supplier_ceo_name: source.supplier_ceo_name ?? null,
    supplier_address: source.supplier_address ?? null,
    supplier_email: source.supplier_email ?? null,
    customer_biz_no: source.customer_biz_no ?? null,
    customer_branch_no: source.customer_branch_no ?? null,
    customer_company_name: source.customer_company_name ?? null,
    customer_ceo_name: source.customer_ceo_name ?? null,
    customer_address: source.customer_address ?? null,
    customer_email1: source.customer_email1 ?? null,
    customer_email2: source.customer_email2 ?? null,
    item_name: source.item_name ?? null,
    item_spec: source.item_spec ?? null,
    item_qty: normalizeDecimal(source.item_qty, '품목수량', approvalNo),
    item_unit_price: normalizeDecimal(source.item_unit_price, '품목단가', approvalNo),
    item_supply_amount: normalizeDecimal(source.item_supply_amount, '품목공급가액', approvalNo),
    item_tax_amount: normalizeDecimal(source.item_tax_amount, '품목세액', approvalNo),
    item_remark: source.item_remark ?? null,
    remark: source.remark ?? null,
    status: 'initial',
    cancel_yn: row.cancelYn ? 1 : 0
  };
  if (payload.total_amount === void 0 || payload.total_amount === null) {
    throw new PaymentUploadApplyError(
      'PREVIEW_HAS_ERRORS',
      `세금계산서 합계금액 누락: approval_no=${approvalNo ?? 'unknown'}`,
      400
    );
  }
  return payload;
};
const insertTaxRows = async (executor, rows) => {
  if (!rows.length) return 0;
  const taxDataRows = rows.map((row) => buildTaxInsertPayload(row));
  taxDataRows.forEach((taxData) => validateTaxInsertRequiredColumns(taxData));
  let affectedRows = 0;
  for (const chunk of chunkRows(taxDataRows)) {
    const result = await executor.execute(sql`
      insert into tax_invoice_sales
        (${sql.raw(TAX_INSERT_COLUMNS.map((column) => `\`${column}\``).join(', '))})
      values ${sql.join(
        chunk.map(
          (row) =>
            sql`(${sql.join(
              TAX_INSERT_COLUMNS.map((column) => sqlValue(row[column])),
              sql`, `
            )})`
        ),
        sql`, `
      )}
    `);
    affectedRows += readAffectedRows(result);
  }
  return affectedRows;
};
export { PaymentUploadApplyError, TAX_INSERT_COLUMNS, countPaymentMapRows, insertCardRows, insertTaxRows };
