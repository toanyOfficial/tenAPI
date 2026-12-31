// Adapted from dandorak_web e8514ac, lib/admin-deposit-request-service.ts
import { sql } from 'drizzle-orm';
import { db } from '../orders/db.js';
const toRows = (result) => {
  if (Array.isArray(result)) {
    const first = result[0];
    if (Array.isArray(first)) return first;
    return result;
  }
  const withRows = result;
  return Array.isArray(withRows.rows) ? withRows.rows : [];
};
const DEPOSIT_REQUEST_STATUS = ['PENDING', 'EXCEL_CREATED', 'COMPLETED'];
const AdminDepositRequestValidationError = class extends Error {
  constructor(code, message, field, status = 400) {
    super(message);
    this.code = code;
    this.field = field;
    this.status = status;
    this.name = 'AdminDepositRequestValidationError';
  }
  code;
  field;
  status;
};
const isValidStatus = (value) => DEPOSIT_REQUEST_STATUS.includes(value);
const mapRow = (row) => ({
  id: Number(row.id ?? 0),
  recipientId: Number(row.recipient_id ?? 0),
  recipientName: String(row.recipient_name ?? ''),
  bankCode: row.bank_code ? String(row.bank_code) : null,
  bankName: row.bank_name ? String(row.bank_name) : null,
  accountNumber: row.account_number ? String(row.account_number) : null,
  accountHolder: row.account_holder ? String(row.account_holder) : null,
  amount: Number(row.amount ?? 0),
  memoOverride: row.memo_override ? String(row.memo_override) : null,
  memo: row.memo ? String(row.memo) : null,
  depositDisplay: row.deposit_display ? String(row.deposit_display) : null,
  withdrawDisplay: row.withdraw_display ? String(row.withdraw_display) : null,
  status: row.status ? String(row.status) : 'PENDING',
  createdAt: String(row.created_at ?? ''),
  updatedAt: String(row.updated_at ?? '')
});
async function listAdminDepositRequests(filters) {
  const status = filters.status?.trim() || null;
  const from = filters.from?.trim() || null;
  const to = filters.to?.trim() || null;
  const recipientName = filters.recipientName?.trim() || null;
  const safeLimit = Math.min(Math.max(Number(filters.limit || 100), 1), 300);
  if (status && !isValidStatus(status)) {
    throw new AdminDepositRequestValidationError('STATUS_INVALID', '유효하지 않은 status입니다.', 'status');
  }
  if ((from && !to) || (!from && to)) {
    throw new AdminDepositRequestValidationError(
      'DATE_REQUIRED',
      'from/to는 함께 전달되어야 합니다.',
      from ? 'to' : 'from'
    );
  }
  if (from && to && from > to) {
    throw new AdminDepositRequestValidationError(
      'DATE_RANGE_INVALID',
      'from은 to보다 클 수 없습니다.',
      'from'
    );
  }
  const whereParts = [sql`1 = 1`];
  if (status) {
    whereParts.push(sql`dr.status = ${status}`);
  }
  if (from && to) {
    whereParts.push(sql`date(dr.created_at) between ${from} and ${to}`);
  }
  if (recipientName) {
    whereParts.push(sql`r.name like ${`%${recipientName}%`}`);
  }
  const result = await db.execute(sql`
    select
      dr.id,
      dr.recipient_id,
      r.name as recipient_name,
      r.bank_code,
      b.name as bank_name,
      r.account_number,
      r.account_holder,
      dr.amount,
      dr.memo_override,
      coalesce(dr.memo_override, r.memo) as memo,
      r.deposit_display,
      r.withdraw_display,
      dr.status,
      dr.created_at,
      dr.updated_at
    from deposit_requests dr
    join recipients r on r.id = dr.recipient_id
    left join banks b on b.code = r.bank_code
    where ${sql.join(whereParts, sql` and `)}
    order by dr.created_at desc, dr.id desc
    limit ${safeLimit}
  `);
  return toRows(result).map(mapRow);
}
async function getAdminDepositRequestById(id) {
  if (!Number.isInteger(id) || id <= 0) {
    throw new AdminDepositRequestValidationError('REQUEST_ID_INVALID', '유효하지 않은 id입니다.', 'id');
  }
  const result = await db.execute(sql`
    select
      dr.id,
      dr.recipient_id,
      r.name as recipient_name,
      r.bank_code,
      b.name as bank_name,
      r.account_number,
      r.account_holder,
      dr.amount,
      dr.memo_override,
      coalesce(dr.memo_override, r.memo) as memo,
      r.deposit_display,
      r.withdraw_display,
      dr.status,
      dr.created_at,
      dr.updated_at
    from deposit_requests dr
    join recipients r on r.id = dr.recipient_id
    left join banks b on b.code = r.bank_code
    where dr.id = ${id}
    limit 1
  `);
  const [row] = toRows(result);
  return row ? mapRow(row) : null;
}
async function updateAdminDepositRequestStatus(id, status) {
  if (!Number.isInteger(id) || id <= 0) {
    throw new AdminDepositRequestValidationError('REQUEST_ID_INVALID', '유효하지 않은 id입니다.', 'id');
  }
  const normalizedStatus = String(status ?? '').trim();
  if (!isValidStatus(normalizedStatus)) {
    throw new AdminDepositRequestValidationError('STATUS_INVALID', '유효하지 않은 status입니다.', 'status');
  }
  await db.execute(sql`
    update deposit_requests
    set
      status = ${normalizedStatus}
    where id = ${id}
  `);
  return getAdminDepositRequestById(id);
}
export {
  AdminDepositRequestValidationError,
  getAdminDepositRequestById,
  listAdminDepositRequests,
  updateAdminDepositRequestStatus
};
