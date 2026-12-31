// Adapted from dandorak_web e8514ac, lib/admin-deposit-excel-service.ts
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
const AdminDepositExcelError = class extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
    this.name = 'AdminDepositExcelError';
  }
  code;
  status;
};
const MAX_IDS = 1e3;
const MAX_PENDING_EXPORT = 5e3;
const formatTimestamp = (date = new Date()) => {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}_${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}`;
};
const normalizeIds = (ids) => {
  if (!Array.isArray(ids) || ids.length === 0) {
    throw new AdminDepositExcelError('IDS_REQUIRED', 'ids는 1개 이상 필요합니다.');
  }
  const parsed = ids.map((id) => Number(id));
  if (parsed.some((id) => !Number.isInteger(id) || id <= 0)) {
    throw new AdminDepositExcelError('IDS_INVALID', 'ids는 양의 정수 배열이어야 합니다.');
  }
  const deduped = [...new Set(parsed)];
  if (deduped.length > MAX_IDS) {
    throw new AdminDepositExcelError('TOO_MANY_IDS', `한 번에 최대 ${MAX_IDS}건까지 생성할 수 있습니다.`);
  }
  return deduped;
};
const mapSourceRow = (row) => ({
  id: Number(row.id ?? 0),
  bankName: String(row.bank_name ?? ''),
  accountNumber: String(row.account_number ?? ''),
  amount: Number(row.amount ?? 0),
  accountHolder: String(row.account_holder ?? ''),
  depositDisplay: String(row.deposit_display ?? ''),
  withdrawDisplay: String(row.withdraw_display ?? ''),
  memo: String(row.memo ?? ''),
  cmsCode: String(row.cms_code ?? ''),
  phone: String(row.phone ?? '')
});
const escapeCsv = (value) => {
  const text = String(value ?? '');
  if (/[",\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
};
const buildWorkbookBuffer = (rows) => {
  for (const row of rows) {
    if (
      !row.bankName.trim() ||
      !row.accountNumber.trim() ||
      !row.accountHolder.trim() ||
      !Number.isSafeInteger(row.amount) ||
      row.amount <= 0 ||
      Object.values(row).some((v) => typeof v === 'string' && (/^\s*[=+@-]/.test(v) || /[\r\n\t]/.test(v)))
    ) {
      throw new AdminDepositExcelError('INVALID_TRANSFER_ROW', 'Invalid transfer row', 422);
    }
  }
  const headers = [
    '입금은행',
    '입금계좌번호',
    '입금액',
    '예상예금주',
    '입금통장표시',
    '출금통장표시',
    '메모',
    'CMS코드',
    '받는분 휴대폰번호'
  ];
  const lines = [headers.map(escapeCsv).join(',')];
  for (const row of rows) {
    lines.push(
      [
        row.bankName,
        row.accountNumber,
        row.amount,
        row.accountHolder,
        row.depositDisplay,
        row.withdrawDisplay,
        row.memo,
        row.cmsCode,
        row.phone
      ]
        .map(escapeCsv)
        .join(',')
    );
  }
  return Buffer.from(`\uFEFF${lines.join('\n')}`, 'utf8');
};
const fetchPendingRowsByIdsForUpdate = async (tx, ids) => {
  const idSql = sql.join(
    ids.map((id) => sql`${id}`),
    sql`, `
  );
  const selectedResult = await tx.execute(sql`
    select
      dr.id,
      b.name as bank_name,
      r.account_number,
      dr.amount,
      r.account_holder,
      r.deposit_display,
      r.withdraw_display,
      coalesce(dr.memo_override, r.memo, '') as memo,
      r.cms_code,
      r.phone
    from deposit_requests dr
    join recipients r on r.id = dr.recipient_id
    left join banks b on b.code = r.bank_code
    where dr.id in (${idSql})
      and dr.status = 'PENDING'
    order by dr.id asc
    for update of dr, r
  `);
  return toRows(selectedResult).map(mapSourceRow);
};
const updateStatusExcelCreated = async (tx, ids) => {
  const idSql = sql.join(
    ids.map((id) => sql`${id}`),
    sql`, `
  );
  const updateResult = await tx.execute(sql`
    update deposit_requests
    set
      status = 'EXCEL_CREATED'
    where id in (${idSql})
      and status = 'PENDING'
  `);
  const packet = Array.isArray(updateResult) ? updateResult[0] : updateResult;
  return Number(packet?.affectedRows ?? 0);
};
const createExcelResult = (buffer, ids) => ({
  fileName: `hana_bulk_transfer_${formatTimestamp()}.csv`,
  contentType: 'text/csv; charset=utf-8',
  buffer,
  count: ids.length,
  ids
});
async function generateHanaTransferExcelByIds(ids) {
  const normalizedIds = normalizeIds(ids);
  return db.transaction(async (tx) => {
    const rows = await fetchPendingRowsByIdsForUpdate(tx, normalizedIds);
    if (rows.length !== normalizedIds.length) {
      throw new AdminDepositExcelError(
        'PENDING_NOT_FOUND',
        '선택한 요청 중 PENDING 상태가 아니거나 존재하지 않는 항목이 포함되어 있습니다.'
      );
    }
    const workbookBuffer = buildWorkbookBuffer(rows);
    const affectedRows = await updateStatusExcelCreated(tx, normalizedIds);
    if (affectedRows !== normalizedIds.length) {
      throw new AdminDepositExcelError(
        'STATUS_UPDATE_CONFLICT',
        '엑셀 생성 중 상태 변경 충돌이 발생했습니다. 다시 시도해 주세요.',
        409
      );
    }
    return {
      total: rows.reduce((n, r) => n + Number(r.amount), 0),
      ...createExcelResult(workbookBuffer, normalizedIds)
    };
  });
}
async function generateHanaTransferExcelForAllPending() {
  return db.transaction(async (tx) => {
    const idRowsResult = await tx.execute(sql`
      select id
      from deposit_requests
      where status = 'PENDING'
      order by id asc
      limit ${MAX_PENDING_EXPORT + 1}
      for update
    `);
    const ids = toRows(idRowsResult)
      .map((row) => Number(row.id ?? 0))
      .filter((id) => id > 0);
    if (ids.length > MAX_PENDING_EXPORT) throw new AdminDepositExcelError('TOO_MANY', 'limit', 409);
    if (!ids.length) {
      throw new AdminDepositExcelError('NO_PENDING', 'PENDING 상태 데이터가 없습니다.');
    }
    const rows = await fetchPendingRowsByIdsForUpdate(tx, ids);
    if (rows.length !== ids.length) {
      throw new AdminDepositExcelError(
        'STATUS_UPDATE_CONFLICT',
        '엑셀 생성 중 상태 확인 충돌이 발생했습니다. 다시 시도해 주세요.',
        409
      );
    }
    const workbookBuffer = buildWorkbookBuffer(rows);
    const affectedRows = await updateStatusExcelCreated(tx, ids);
    if (affectedRows !== ids.length) {
      throw new AdminDepositExcelError(
        'STATUS_UPDATE_CONFLICT',
        '엑셀 생성 중 상태 변경 충돌이 발생했습니다. 다시 시도해 주세요.',
        409
      );
    }
    return {
      total: rows.reduce((n, r) => n + Number(r.amount), 0),
      ...createExcelResult(workbookBuffer, ids)
    };
  });
}
export { AdminDepositExcelError, generateHanaTransferExcelByIds, generateHanaTransferExcelForAllPending };
