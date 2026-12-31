import { sql } from 'drizzle-orm';
import { db } from './context.js';

const toRows = (result) => {
  if (Array.isArray(result)) {
    const first = result[0];
    if (Array.isArray(first)) return first;
    return result;
  }
  const withRows = result;
  return Array.isArray(withRows.rows) ? withRows.rows : [];
};
const unique = (values) => Array.from(new Set(values.filter(Boolean)));
const normalizeText = (value) => value.trim().replace(/\s+/g, ' ');
const provinceAliases = (province) => {
  const normalized = normalizeText(province);
  const withoutSuffix = normalized
    .replace(/특별시$/u, '')
    .replace(/광역시$/u, '')
    .replace(/특별자치시$/u, '')
    .replace(/특별자치도$/u, '')
    .replace(/자치도$/u, '')
    .replace(/도$/u, '');
  const aliases = [normalized];
  if (withoutSuffix) {
    aliases.push(withoutSuffix);
  }
  const canonicalMap = {
    서울: ['서울특별시'],
    경기: ['경기도'],
    인천: ['인천광역시']
  };
  aliases.push(...(canonicalMap[normalized] ?? []));
  aliases.push(...(canonicalMap[withoutSuffix] ?? []));
  return unique(aliases.map(normalizeText));
};
const districtAliases = (district) => {
  const normalized = normalizeText(district);
  return unique([normalized, normalized.replace(/\s+/g, '')]);
};
const valuesForIn = (values) =>
  sql.join(
    values.map((value) => sql`${value}`),
    sql`, `
  );
async function fetchDistrictPolicy(province, district, executor = db) {
  const normalizedProvince = normalizeText(province);
  const normalizedDistrict = normalizeText(district);
  if (!normalizedProvince || !normalizedDistrict) {
    return null;
  }
  const provinceCandidates = provinceAliases(normalizedProvince);
  const districtCandidates = districtAliases(normalizedDistrict);
  const result = await executor.execute(sql`
    select
      province,
      district,
      delivery_fee as deliveryFee,
      minimum_order_amount as minimumOrderAmount
    from district_master
    where province in (${valuesForIn(provinceCandidates)})
      and (
        district in (${valuesForIn(districtCandidates)})
        or replace(district, ' ', '') = ${normalizedDistrict.replace(/\s+/g, '')}
      )
    
  `);
  const rows = toRows(result);
  const row =
    rows.find(
      (candidate) =>
        String(candidate.province ?? '') === normalizedProvince &&
        String(candidate.district ?? '') === normalizedDistrict
    ) ?? rows[0];
  if (!row) {
    return null;
  }
  return {
    province: String(row.province ?? normalizedProvince),
    district: String(row.district ?? normalizedDistrict),
    deliveryFee: Number(row.deliveryFee ?? row.delivery_fee ?? 0),
    minimumOrderAmount: Number(row.minimumOrderAmount ?? row.minimum_order_amount ?? 0)
  };
}

export { fetchDistrictPolicy };
