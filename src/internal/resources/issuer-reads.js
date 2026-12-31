import { sql } from 'drizzle-orm';
import { db } from '../queries/context.js';
const toRows = (result) => {
  if (Array.isArray(result)) {
    const first = result[0];
    if (Array.isArray(first)) return first;
    return result;
  }
  const withRows = result;
  return Array.isArray(withRows.rows) ? withRows.rows : [];
};
const normalizeKeyword = (value) => value.trim().toLowerCase().replace(/\s+/g, ' ');
const digitsOnly = (value) => value.replace(/\D/g, '');
export async function searchVendors(keyword, limit = 100) {
  const trimmed = keyword.trim();
  const normalized = normalizeKeyword(keyword);
  const digits = digitsOnly(keyword);
  const safeLimit = Math.min(Math.max(Number(limit || 100), 1), 300);
  const whereParts = [sql`1 = 1`];
  if (trimmed) {
    const likeRaw = `%${trimmed}%`;
    const likeNormalized = `%${normalized}%`;
    const likeDigits = `%${digits}%`;
    whereParts.push(sql`(
      vm.official_name like ${likeRaw}
      or lower(vm.official_name) like ${likeNormalized}
      or vm.representative_name like ${likeRaw}
      or lower(vm.representative_name) like ${likeNormalized}
      or vm.phone like ${likeRaw}
      ${digits ? sql`or replace(replace(replace(replace(vm.phone, '-', ''), ' ', ''), '.', ''), '+', '') like ${likeDigits}` : sql``}
      or vm.channel_nickname like ${likeRaw}
      or lower(vm.channel_nickname) like ${likeNormalized}
      or vm.primary_email like ${likeRaw}
      or lower(vm.primary_email) like ${likeNormalized}
      or vm.address like ${likeRaw}
      or vm.business_no like ${likeRaw}
      or vm.unique_no like ${likeRaw}
      or vm.business_no_digits = ${digits || '-'}
      or vm.unique_no_digits = ${digits || '-'}
      or exists (
        select 1
        from vendor_keyword vk
        where vk.vendor_id = vm.vendor_id
          and (
            vk.keyword like ${likeRaw}
            or lower(vk.keyword) like ${likeNormalized}
            or vk.keyword_normalized like ${likeNormalized}
            ${digits ? sql`or replace(vk.keyword, '-', '') like ${likeDigits}` : sql``}
          )
      )
    )`);
  }
  const result = await db.execute(sql`
    select
      vm.vendor_id,
      vm.official_name,
      vm.business_no,
      vm.unique_no,
      vm.representative_name,
      vm.phone,
      vm.channel_nickname,
      vm.primary_email,
      vm.address,
      vm.created_at,
      vm.updated_at,
      (
        select count(*) from vendor_keyword vk where vk.vendor_id = vm.vendor_id
      ) as keyword_count,
      (
        select group_concat(vk.keyword order by vk.keyword_id desc separator '||')
        from vendor_keyword vk
        where vk.vendor_id = vm.vendor_id
      ) as keyword_list
    from vendor_master vm
    where ${sql.join(whereParts, sql` and `)}
    order by
      case
        when ${trimmed} = '' then 0
        when lower(vm.official_name) = lower(${trimmed}) then 1
        when lower(vm.channel_nickname) = lower(${trimmed}) then 2
        when ${digits ? sql`replace(replace(replace(replace(vm.phone, '-', ''), ' ', ''), '.', ''), '+', '') = ${digits}` : sql`0 = 1`} then 3
        when vm.business_no_digits = ${digits || '-'} then 4
        when vm.unique_no_digits = ${digits || '-'} then 5
        else 9
      end,
      vm.official_name asc
    limit ${safeLimit}
  `);
  return toRows(result).map((row) => ({
    vendorId: Number(row.vendor_id),
    officialName: String(row.official_name ?? ''),
    businessNo: row.business_no ? String(row.business_no) : null,
    uniqueNo: row.unique_no ? String(row.unique_no) : null,
    representativeName: row.representative_name ? String(row.representative_name) : null,
    phone: String(row.phone ?? ''),
    channelNickname: String(row.channel_nickname ?? ''),
    primaryEmail: row.primary_email ? String(row.primary_email) : null,
    address: row.address ? String(row.address) : null,
    createdAt: row.created_at ? String(row.created_at) : null,
    updatedAt: row.updated_at ? String(row.updated_at) : null,
    keywordCount: Number(row.keyword_count ?? 0),
    keywordPreview: String(row.keyword_list ?? '')
      .split('||')
      .filter(Boolean)
      .slice(0, 3)
  }));
}
export async function fetchVendorDetail(vendorId) {
  const masterRes = await db.execute(sql`
    select
      vendor_id, official_name, business_no, business_no_digits, unique_no, unique_no_digits,
      representative_name, phone, channel_nickname, address, open_date, primary_email, memo, created_at, updated_at
    from vendor_master
    where vendor_id = ${vendorId}
    limit 1
  `);
  const [master] = toRows(masterRes);
  if (!master) return null;
  const keywordsRes = await db.execute(sql`
    select keyword_id, keyword, keyword_normalized, keyword_type, created_at
    from vendor_keyword
    where vendor_id = ${vendorId}
    order by keyword asc, keyword_id asc
  `);
  return {
    master: {
      vendorId: Number(master.vendor_id),
      officialName: String(master.official_name ?? ''),
      businessNo: master.business_no ? String(master.business_no) : null,
      businessNoDigits: master.business_no_digits ? String(master.business_no_digits) : null,
      uniqueNo: master.unique_no ? String(master.unique_no) : null,
      uniqueNoDigits: master.unique_no_digits ? String(master.unique_no_digits) : null,
      representativeName: master.representative_name ? String(master.representative_name) : null,
      phone: String(master.phone ?? ''),
      channelNickname: String(master.channel_nickname ?? ''),
      address: master.address ? String(master.address) : null,
      openDate: master.open_date ? String(master.open_date) : null,
      primaryEmail: master.primary_email ? String(master.primary_email) : null,
      memo: master.memo ? String(master.memo) : null,
      createdAt: master.created_at ? String(master.created_at) : null,
      updatedAt: master.updated_at ? String(master.updated_at) : null
    },
    keywords: toRows(keywordsRes).map((row) => ({
      keywordId: Number(row.keyword_id),
      keyword: String(row.keyword ?? ''),
      keywordNormalized: row.keyword_normalized ? String(row.keyword_normalized) : null,
      keywordType: row.keyword_type ? String(row.keyword_type) : null,
      createdAt: row.created_at ? String(row.created_at) : null,
      updatedAt: null
    }))
  };
}
