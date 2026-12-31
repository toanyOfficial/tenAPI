// Adapted from dandorak_web e8514ac, lib/admin-recipient-service.ts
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
const splitAliases = (value) => {
  if (!value) return [];
  return String(value)
    .split('||')
    .map((alias) => alias.trim())
    .filter(Boolean);
};
const mapRecipient = (row) => ({
  id: Number(row.id ?? 0),
  name: String(row.name ?? ''),
  bankCode: row.bank_code ? String(row.bank_code) : null,
  bankName: row.bank_name ? String(row.bank_name) : null,
  accountNumber: row.account_number ? String(row.account_number) : null,
  accountHolder: row.account_holder ? String(row.account_holder) : null,
  depositDisplay: row.deposit_display ? String(row.deposit_display) : null,
  withdrawDisplay: row.withdraw_display ? String(row.withdraw_display) : null,
  memo: row.memo ? String(row.memo) : null,
  cmsCode: row.cms_code ? String(row.cms_code) : null,
  phone: row.phone ? String(row.phone) : null,
  createdAt: row.created_at ? String(row.created_at) : null,
  updatedAt: row.updated_at ? String(row.updated_at) : null,
  aliases: splitAliases(row.alias_list)
});
const AdminRecipientValidationError = class extends Error {
  constructor(code, message, field, status = 400) {
    super(message);
    this.code = code;
    this.field = field;
    this.status = status;
    this.name = 'AdminRecipientValidationError';
  }
  code;
  field;
  status;
};
const normalizeOptionalDatetime = (value, field) => {
  if (value === null || value === void 0 || value === '') return null;
  if (typeof value !== 'string') {
    throw new AdminRecipientValidationError(
      field === 'created_at' ? 'CREATED_AT_INVALID' : 'UPDATED_AT_INVALID',
      `${field}은 문자열이어야 합니다.`,
      field
    );
  }
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    throw new AdminRecipientValidationError(
      field === 'created_at' ? 'CREATED_AT_INVALID' : 'UPDATED_AT_INVALID',
      `${field} 형식이 올바르지 않습니다.`,
      field
    );
  }
  return trimmed;
};
const normalizeNullableString = (value) => {
  if (value === null || value === void 0) return null;
  const normalized = String(value).trim();
  return normalized || null;
};
const ensureLength = (value, max, error) => {
  if (value && value.length > max) {
    throw error;
  }
};
const normalizeAliases = (aliases) => {
  if (aliases === null || aliases === void 0) return [];
  if (!Array.isArray(aliases)) {
    throw new AdminRecipientValidationError('ALIASES_INVALID', 'aliases는 배열이어야 합니다.', 'aliases');
  }
  const normalized = aliases.map((alias) => String(alias ?? '').trim()).filter(Boolean);
  const deduped = [...new Set(normalized)];
  if (deduped.length > 5) {
    throw new AdminRecipientValidationError(
      'ALIAS_COUNT_EXCEEDED',
      'alias는 최대 5개까지 허용됩니다.',
      'aliases'
    );
  }
  deduped.forEach((alias) => {
    if (alias.length > 100) {
      throw new AdminRecipientValidationError(
        'ALIAS_TOO_LONG',
        '각 alias는 100자 이하여야 합니다.',
        'aliases'
      );
    }
  });
  return deduped;
};
async function assertBankCodeExists(bankCode) {
  if (!bankCode) return;
  const result = await db.execute(sql`
    select code
    from banks
    where code = ${bankCode}
    limit 1
  `);
  const [row] = toRows(result);
  if (!row) {
    throw new AdminRecipientValidationError(
      'BANK_CODE_INVALID',
      '유효하지 않은 bank_code입니다.',
      'bank_code'
    );
  }
}
function normalizeRecipientInput(input) {
  const name = normalizeNullableString(input.name);
  if (!name) {
    throw new AdminRecipientValidationError('NAME_REQUIRED', 'name은 필수입니다.', 'name');
  }
  ensureLength(
    name,
    100,
    new AdminRecipientValidationError('NAME_TOO_LONG', 'name은 100자 이하여야 합니다.', 'name')
  );
  const bankCode = normalizeNullableString(input.bankCode);
  ensureLength(
    bankCode,
    10,
    new AdminRecipientValidationError('BANK_CODE_INVALID', 'bank_code는 10자 이하여야 합니다.', 'bank_code')
  );
  const accountNumber = normalizeNullableString(input.accountNumber);
  ensureLength(
    accountNumber,
    50,
    new AdminRecipientValidationError(
      'ACCOUNT_NUMBER_TOO_LONG',
      'account_number는 50자 이하여야 합니다.',
      'account_number'
    )
  );
  const accountHolder = normalizeNullableString(input.accountHolder);
  ensureLength(
    accountHolder,
    100,
    new AdminRecipientValidationError(
      'ACCOUNT_HOLDER_TOO_LONG',
      'account_holder는 100자 이하여야 합니다.',
      'account_holder'
    )
  );
  const depositDisplay = normalizeNullableString(input.depositDisplay);
  ensureLength(
    depositDisplay,
    100,
    new AdminRecipientValidationError(
      'DEPOSIT_DISPLAY_TOO_LONG',
      'deposit_display는 100자 이하여야 합니다.',
      'deposit_display'
    )
  );
  const withdrawDisplay = normalizeNullableString(input.withdrawDisplay);
  ensureLength(
    withdrawDisplay,
    100,
    new AdminRecipientValidationError(
      'WITHDRAW_DISPLAY_TOO_LONG',
      'withdraw_display는 100자 이하여야 합니다.',
      'withdraw_display'
    )
  );
  const memo = normalizeNullableString(input.memo);
  ensureLength(
    memo,
    255,
    new AdminRecipientValidationError('MEMO_TOO_LONG', 'memo는 255자 이하여야 합니다.', 'memo')
  );
  const cmsCode = normalizeNullableString(input.cmsCode);
  ensureLength(
    cmsCode,
    50,
    new AdminRecipientValidationError('CMS_CODE_TOO_LONG', 'cms_code는 50자 이하여야 합니다.', 'cms_code')
  );
  const phone = normalizeNullableString(input.phone);
  ensureLength(
    phone,
    20,
    new AdminRecipientValidationError('PHONE_TOO_LONG', 'phone은 20자 이하여야 합니다.', 'phone')
  );
  const aliases = normalizeAliases(input.aliases);
  const createdAt = normalizeOptionalDatetime(input.createdAt, 'created_at');
  const updatedAt = normalizeOptionalDatetime(input.updatedAt, 'updated_at');
  return {
    name,
    bankCode,
    accountNumber,
    accountHolder,
    depositDisplay,
    withdrawDisplay,
    memo,
    cmsCode,
    phone,
    aliases,
    createdAt,
    updatedAt
  };
}
async function listAdminRecipients(keyword, limit = 100) {
  const trimmedKeyword = keyword.trim();
  const safeLimit = Math.min(Math.max(Number(limit || 100), 1), 200);
  const likeKeyword = `%${trimmedKeyword}%`;
  const whereClause = trimmedKeyword
    ? sql`
      (
        r.name like ${likeKeyword}
        or r.account_holder like ${likeKeyword}
        or r.phone like ${likeKeyword}
        or exists (
          select 1
          from recipient_aliases ra2
          where ra2.recipient_id = r.id
            and ra2.alias like ${likeKeyword}
        )
      )
    `
    : sql`1 = 1`;
  const result = await db.execute(sql`
    select
      r.id,
      r.name,
      r.bank_code,
      b.name as bank_name,
      r.account_number,
      r.account_holder,
      r.deposit_display,
      r.withdraw_display,
      r.memo,
      r.cms_code,
      r.phone,
      r.created_at,
      r.updated_at,
      group_concat(distinct ra.alias order by ra.id asc separator '||') as alias_list
    from recipients r
    left join banks b on b.code = r.bank_code
    left join recipient_aliases ra on ra.recipient_id = r.id
    where ${whereClause}
    group by
      r.id,
      r.name,
      r.bank_code,
      b.name,
      r.account_number,
      r.account_holder,
      r.deposit_display,
      r.withdraw_display,
      r.memo,
      r.cms_code,
      r.phone,
      r.created_at,
      r.updated_at
    order by r.id desc
    limit ${safeLimit}
  `);
  return toRows(result).map(mapRecipient);
}
async function getAdminRecipientById(id) {
  const result = await db.execute(sql`
    select
      r.id,
      r.name,
      r.bank_code,
      b.name as bank_name,
      r.account_number,
      r.account_holder,
      r.deposit_display,
      r.withdraw_display,
      r.memo,
      r.cms_code,
      r.phone,
      r.created_at,
      r.updated_at,
      group_concat(distinct ra.alias order by ra.id asc separator '||') as alias_list
    from recipients r
    left join banks b on b.code = r.bank_code
    left join recipient_aliases ra on ra.recipient_id = r.id
    where r.id = ${id}
    group by
      r.id,
      r.name,
      r.bank_code,
      b.name,
      r.account_number,
      r.account_holder,
      r.deposit_display,
      r.withdraw_display,
      r.memo,
      r.cms_code,
      r.phone,
      r.created_at,
      r.updated_at
    limit 1
  `);
  const [row] = toRows(result);
  return row ? mapRecipient(row) : null;
}
async function createAdminRecipient(input) {
  const normalized = normalizeRecipientInput(input);
  await assertBankCodeExists(normalized.bankCode);
  const recipientId = await db.transaction(async (tx) => {
    const insertResult = await tx.execute(sql`
      insert into recipients (
        name,
        bank_code,
        account_number,
        account_holder,
        deposit_display,
        withdraw_display,
        memo,
        cms_code,
        phone
      ) values (
        ${normalized.name},
        ${normalized.bankCode},
        ${normalized.accountNumber},
        ${normalized.accountHolder},
        ${normalized.depositDisplay},
        ${normalized.withdrawDisplay},
        ${normalized.memo},
        ${normalized.cmsCode},
        ${normalized.phone}
      )
    `);
    const newRecipientId = readInsertId(insertResult);
    if (!newRecipientId) {
      throw new Error('recipient insert failed');
    }
    if (normalized.createdAt || normalized.updatedAt) {
      await tx.execute(sql`
        update recipients
        set
          created_at = coalesce(${normalized.createdAt}, created_at),
          updated_at = coalesce(${normalized.updatedAt}, updated_at)
        where id = ${newRecipientId}
      `);
    }
    for (const alias of normalized.aliases) {
      await tx.execute(sql`
        insert into recipient_aliases (recipient_id, alias)
        values (${newRecipientId}, ${alias})
      `);
    }
    return newRecipientId;
  });
  const created = await getAdminRecipientById(recipientId);
  if (!created) throw new Error('created recipient not found');
  return created;
}
async function updateAdminRecipient(id, input) {
  const existing = await getAdminRecipientById(id);
  if (!existing) return null;
  const normalized = normalizeRecipientInput(input);
  await assertBankCodeExists(normalized.bankCode);
  await db.transaction(async (tx) => {
    await tx.execute(sql`
      update recipients
      set
        name = ${normalized.name},
        bank_code = ${normalized.bankCode},
        account_number = ${normalized.accountNumber},
        account_holder = ${normalized.accountHolder},
        deposit_display = ${normalized.depositDisplay},
        withdraw_display = ${normalized.withdrawDisplay},
        memo = ${normalized.memo},
        cms_code = ${normalized.cmsCode},
        phone = ${normalized.phone}
      where id = ${id}
    `);
    await tx.execute(sql`delete from recipient_aliases where recipient_id = ${id}`);
    for (const alias of normalized.aliases) {
      await tx.execute(sql`
        insert into recipient_aliases (recipient_id, alias)
        values (${id}, ${alias})
      `);
    }
  });
  const updated = await getAdminRecipientById(id);
  if (!updated) throw new Error('updated recipient not found');
  return updated;
}
async function deleteAdminRecipient(id) {
  const result = await db.execute(sql`delete from recipients where id = ${id}`);
  const packet = Array.isArray(result) ? result[0] : result;
  return Number(packet?.affectedRows ?? 0) > 0;
}
export {
  AdminRecipientValidationError,
  createAdminRecipient,
  deleteAdminRecipient,
  getAdminRecipientById,
  listAdminRecipients,
  updateAdminRecipient
};
