// Adapted from dandorak_web e8514ac, lib/deposit-request-service.ts
import { sql } from 'drizzle-orm';
import { db } from '../orders/db.js';
import { getRecipientById } from './recipient-queries.js';
const toRows = (result) => {
  if (Array.isArray(result)) {
    const first = result[0];
    if (Array.isArray(first)) return first;
    return result;
  }
  const withRows = result;
  return Array.isArray(withRows.rows) ? withRows.rows : [];
};
const readInsertId = (result) => {
  if (Array.isArray(result) && result.length > 0) {
    const first = result[0];
    const insertId2 = Number(first?.insertId ?? 0);
    if (Number.isInteger(insertId2) && insertId2 > 0) return insertId2;
  }
  const direct = result;
  const insertId = Number(direct?.insertId ?? 0);
  if (Number.isInteger(insertId) && insertId > 0) return insertId;
  return 0;
};
const DepositValidationError = class extends Error {
  constructor(code, message, field, status = 400) {
    super(message);
    this.code = code;
    this.field = field;
    this.status = status;
    this.name = 'DepositValidationError';
  }
  code;
  field;
  status;
};
const toPositiveInt = (value) => {
  if (value === null || value === void 0 || value === '') return null;
  const num = Number(value);
  if (!Number.isFinite(num) || !Number.isInteger(num)) return Number.NaN;
  return num;
};
function normalizePayload(payload) {
  const recipientIdCandidate = toPositiveInt(payload.recipientId);
  if (recipientIdCandidate === null) {
    throw new DepositValidationError('RECIPIENT_ID_REQUIRED', 'recipient_id는 필수입니다.', 'recipient_id');
  }
  if (!Number.isInteger(recipientIdCandidate) || recipientIdCandidate <= 0) {
    throw new DepositValidationError(
      'RECIPIENT_ID_INVALID',
      'recipient_id는 1 이상의 정수여야 합니다.',
      'recipient_id'
    );
  }
  const amountCandidate = toPositiveInt(payload.amount);
  if (amountCandidate === null) {
    throw new DepositValidationError('AMOUNT_REQUIRED', 'amount는 필수입니다.', 'amount');
  }
  if (Number.isNaN(amountCandidate)) {
    throw new DepositValidationError('AMOUNT_INVALID', 'amount는 정수여야 합니다.', 'amount');
  }
  if (amountCandidate <= 0) {
    throw new DepositValidationError('AMOUNT_MUST_BE_POSITIVE', 'amount는 0보다 커야 합니다.', 'amount');
  }
  const memoOverrideRaw = payload.memoOverride;
  const memoOverride =
    memoOverrideRaw === null || memoOverrideRaw === void 0 ? null : String(memoOverrideRaw).trim();
  if (memoOverride && memoOverride.length > 255) {
    throw new DepositValidationError(
      'MEMO_TOO_LONG',
      'memo_override는 255자 이하여야 합니다.',
      'memo_override'
    );
  }
  return {
    recipientId: recipientIdCandidate,
    amount: amountCandidate,
    memoOverride: memoOverride || null
  };
}
const mapInsertResult = (row, recipient) => {
  const amount = Number(row.amount ?? 0);
  const memoOverride = row.memo_override ? String(row.memo_override) : null;
  const baseMemo = recipient.memo;
  return {
    id: Number(row.id ?? 0),
    amount,
    memo: memoOverride || baseMemo,
    memoOverride,
    status: String(row.status ?? 'PENDING'),
    createdAt: String(row.created_at ?? ''),
    updatedAt: String(row.updated_at ?? ''),
    recipient: {
      id: recipient.id,
      name: recipient.name,
      bankCode: recipient.bankCode,
      bankName: recipient.bankName,
      accountNumber: recipient.accountNumber,
      accountHolder: recipient.accountHolder,
      depositDisplay: recipient.depositDisplay,
      withdrawDisplay: recipient.withdrawDisplay,
      phone: recipient.phone
    },
    display: {
      primary: {
        bankName: recipient.bankName,
        accountHolder: recipient.accountHolder,
        amount
      },
      folding: {
        recipientName: recipient.name,
        accountNumber: recipient.accountNumber,
        depositDisplay: recipient.depositDisplay,
        withdrawDisplay: recipient.withdrawDisplay,
        memo: memoOverride || baseMemo,
        phone: recipient.phone
      }
    }
  };
};
async function createDepositRequest(payload) {
  const normalized = normalizePayload(payload);
  const recipient = await getRecipientById(normalized.recipientId);
  if (!recipient) {
    throw new DepositValidationError(
      'RECIPIENT_NOT_FOUND',
      'recipient_id에 해당하는 대상이 없습니다.',
      'recipient_id',
      404
    );
  }
  const insertResult = await db.execute(sql`
    insert into deposit_requests (
      recipient_id,
      amount,
      memo_override,
      status
    ) values (
      ${normalized.recipientId},
      ${normalized.amount},
      ${normalized.memoOverride},
      'PENDING'
    )
  `);
  const depositRequestId = readInsertId(insertResult);
  if (!depositRequestId) {
    throw new Error('deposit request insert failed');
  }
  const createdResult = await db.execute(sql`
    select id, amount, memo_override, status, created_at, updated_at
    from deposit_requests
    where id = ${depositRequestId}
    limit 1
  `);
  const [created] = toRows(createdResult);
  if (!created) {
    throw new Error('inserted deposit request not found');
  }
  return mapInsertResult(created, recipient);
}
export { DepositValidationError, createDepositRequest };
