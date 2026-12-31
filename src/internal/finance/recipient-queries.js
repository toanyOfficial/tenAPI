// Adapted from dandorak_web e8514ac, lib/recipient-queries.ts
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
const splitAliases = (value) => {
  if (!value) return [];
  return String(value)
    .split('||')
    .map((alias) => alias.trim())
    .filter(Boolean);
};
const mapRecipientRow = (row) => ({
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
async function searchRecipients(keyword, limit, actor) {
  const trimmedKeyword = keyword.trim();
  const safeLimit = Math.min(Math.max(Number(limit || 30), 1), 100);
  if (!trimmedKeyword) {
    const result2 = await db.execute(sql`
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
        group_concat(distinct ra.alias order by ra.id asc separator '||') as alias_list,
        max(dr.created_at) as latest_deposit_at
      from recipients r join tenapi_recipient_access a on a.recipient_id=r.id and a.tenant_id=${actor.tenant} and a.subject_id=${actor.subject}
      left join banks b on b.code = r.bank_code
      left join recipient_aliases ra on ra.recipient_id = r.id
      left join deposit_requests dr on dr.recipient_id = r.id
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
      order by
        case when max(dr.created_at) is null then 1 else 0 end,
        max(dr.created_at) desc,
        r.id desc
      limit ${safeLimit}
    `);
    return toRows(result2).map(mapRecipientRow);
  }
  const likeKeyword = `%${trimmedKeyword}%`;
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
    from recipients r join tenapi_recipient_access a on a.recipient_id=r.id and a.tenant_id=${actor.tenant} and a.subject_id=${actor.subject}
    left join banks b on b.code = r.bank_code
    left join recipient_aliases ra on ra.recipient_id = r.id
    where
      (
        r.name like ${likeKeyword}
        or r.account_holder like ${likeKeyword}
        or exists (
          select 1
          from recipient_aliases ra2
          where ra2.recipient_id = r.id
            and ra2.alias like ${likeKeyword}
        )
      )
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
    order by
      case
        when r.name = ${trimmedKeyword} then 1
        when r.account_holder = ${trimmedKeyword} then 2
        else 9
      end,
      r.id desc
    limit ${safeLimit}
  `);
  return toRows(result).map(mapRecipientRow);
}
async function getRecipientById(id) {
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
  return row ? mapRecipientRow(row) : null;
}
export { getRecipientById, searchRecipients };
