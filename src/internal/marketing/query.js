import { expect } from '../resources/input.js';
// Adapted from dandorak_web e8514ac, Smartplace normalization and monthly operations.
import { sql } from 'drizzle-orm';
import { db } from '../queries/context.js';
const OPERATIONS_METRIC_CODES = [
  'inflow.total.pv',
  'inflow.channel.pv',
  'inflow.keyword.pv',
  'inflow.hour.pv',
  'call.attempt',
  'call.success',
  'call.missed',
  'call.over_10s',
  'call.under_10s',
  'call.average_seconds'
];
const DEFAULT_CHANNEL_ORDER = [
  '네이버지도',
  '네이버 플레이스광고',
  '네이버검색',
  '네이버 지역소상공인광고',
  '네이버 사이트검색광고',
  '네이버 블로그',
  '네이버 모바일메인',
  '다음검색',
  '네이버 톡톡',
  '네이버 공통',
  '인스타그램',
  '웹사이트'
];
const SMARTCALL_ROWS = [
  { metricCode: 'call.attempt', label: '전화 시도', aggregation: 'sum', unit: 'count' },
  { metricCode: 'call.success', label: '연결 성공', aggregation: 'sum', unit: 'count' },
  { metricCode: 'call.missed', label: '부재중', aggregation: 'sum', unit: 'count' },
  { metricCode: 'call.over_10s', label: '10초 이상 통화', aggregation: 'sum', unit: 'count' },
  { metricCode: 'call.under_10s', label: '10초 미만 통화', aggregation: 'sum', unit: 'count' },
  { metricCode: 'call.average_seconds', label: '평균 통화시간(초)', aggregation: 'average', unit: 'seconds' }
];
const toRows = (result) => {
  if (Array.isArray(result)) {
    const first = result[0];
    if (Array.isArray(first)) return first;
    return result;
  }
  const withRows = result;
  return Array.isArray(withRows.rows) ? withRows.rows : [];
};
const toIsoDate = (date) => date.toISOString().slice(0, 10);
const parseMonth = (value) => {
  const match = value.match(/^(\d{4})-(\d{2})$/);
  if (!match) throw new Error('month는 YYYY-MM 형식이어야 합니다.');
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12)
    throw new Error('month는 YYYY-MM 형식이어야 합니다.');
  const start = new Date(Date.UTC(year, month - 1, 1));
  const end = new Date(Date.UTC(year, month, 0));
  const days = [];
  const cursor = new Date(start);
  while (cursor <= end) {
    days.push(toIsoDate(cursor));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return { month: value, startDate: toIsoDate(start), endDate: toIsoDate(end), days };
};
const toDateText = (value) => {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value ?? '').slice(0, 10);
};
const normalizeDimensionValue = (value, fallback) => {
  const normalized = value.trim();
  return normalized.length ? normalized : fallback;
};
const valueKey = (metricCode, metricDate, dimensionName, dimensionValue) =>
  `${metricCode}\0${metricDate}\0${dimensionName}\0${dimensionValue}`;
const buildCollectedDates = (rows, metricCode) =>
  new Set(rows.filter((row) => row.metricCode === metricCode).map((row) => row.metricDate));
const hasAnyValue = (values) => Object.values(values).some((value) => value !== null && value !== void 0);
const sumValues = (values) =>
  Object.values(values).reduce(
    (sum, value) => sum + (typeof value === 'number' && Number.isFinite(value) ? value : 0),
    0
  );
const sumOrNull = (values) => (hasAnyValue(values) ? sumValues(values) : null);
const averageValues = (values) => {
  const finite = Object.values(values).filter((value) => typeof value === 'number' && Number.isFinite(value));
  if (!finite.length) return null;
  return finite.reduce((sum, value) => sum + value, 0) / finite.length;
};
const simpleMetricValues = (days, rows, metricCode) => {
  const byDate = new Map(
    rows.filter((row) => row.metricCode === metricCode).map((row) => [row.metricDate, row.metricValue])
  );
  return Object.fromEntries(days.map((day) => [day, byDate.has(day) ? (byDate.get(day) ?? 0) : null]));
};
const buildDimensionRows = (days, rows, metricCode, dimensionName, fallback, baseOrder = []) => {
  const collected = buildCollectedDates(rows, metricCode);
  const groups = new Map(baseOrder.map((name) => [name, new Map()]));
  for (const r of rows) {
    if (r.metricCode !== metricCode || r.dimensionName !== dimensionName) continue;
    const name = normalizeDimensionValue(r.dimensionValue, fallback);
    if (!groups.has(name)) groups.set(name, new Map());
    groups.get(name).set(r.metricDate, r.metricValue);
  }
  const mapped = Array.from(groups, ([dimensionValue, byDate]) => {
    const values = Object.fromEntries(
      days.map((day) => [day, byDate.get(day) ?? (collected.has(day) ? 0 : null)])
    );
    return { dimensionValue, label: dimensionValue, values, total: sumValues(values) };
  });
  if (!baseOrder.length) {
    return mapped.sort((a, b) => b.total - a.total || a.label.localeCompare(b.label, 'ko'));
  }
  const baseIndex = new Map(baseOrder.map((value, index) => [value, index]));
  return mapped.sort((a, b) => {
    const aBase = baseIndex.get(a.dimensionValue);
    const bBase = baseIndex.get(b.dimensionValue);
    if (aBase !== void 0 && bBase !== void 0) return aBase - bBase;
    if (aBase !== void 0) return -1;
    if (bBase !== void 0) return 1;
    return b.total - a.total || a.label.localeCompare(b.label, 'ko');
  });
};
async function getSmartplaceOperationsTable(monthValue, placeId) {
  const month = parseMonth(monthValue);
  const metricCodeSql = sql.join(
    OPERATIONS_METRIC_CODES.map((code) => sql`${code}`),
    sql`, `
  );
  const result = await db.execute(sql`
    select
      mv.id as valueId,
      m.metric_code as metricCode,
      mv.metric_date as metricDate,
      mv.dimension_name as dimensionName,
      mv.dimension_value as dimensionValue,
      mv.metric_value as metricValue
    from sp_metric_value mv
    inner join sp_metric m on m.id = mv.metric_id
    inner join sp_period p on p.id=mv.period_id inner join sp_business b on b.id=p.business_id where b.place_id=${placeId} and mv.metric_value is not null and m.metric_code in (${metricCodeSql})
      and mv.metric_date between ${month.startDate} and ${month.endDate}
    order by mv.metric_date asc, m.metric_code asc, mv.id asc limit 20001
  `);
  expect(toRows(result).length <= 20000, 'TOO_MANY_VALUES', 422);
  const duplicateWarnings = [];
  const deduped = /* @__PURE__ */ new Map();
  let duplicateCount = 0;
  for (const row of toRows(result)) {
    const metricCode = String(row.metricCode ?? '');
    if (!OPERATIONS_METRIC_CODES.includes(metricCode)) continue;
    const metricDate = toDateText(row.metricDate);
    const metricValue = Number(row.metricValue ?? 0);
    const normalized = {
      valueId: Number(row.valueId ?? 0),
      metricCode,
      metricDate,
      dimensionName: String(row.dimensionName ?? ''),
      dimensionValue: String(row.dimensionValue ?? ''),
      metricValue
    };
    if (!metricDate || !Number.isFinite(metricValue)) continue;
    const key = valueKey(
      normalized.metricCode,
      normalized.metricDate,
      normalized.dimensionName,
      normalized.dimensionValue
    );
    if (deduped.has(key)) {
      duplicateCount += 1;
      if (duplicateWarnings.length < 10)
        duplicateWarnings.push(
          `${normalized.metricCode} ${normalized.metricDate} ${normalized.dimensionName || '-'} ${normalized.dimensionValue || '-'} 중복 값 감지`
        );
      const previous = deduped.get(key);
      if (!previous || normalized.valueId >= previous.valueId) deduped.set(key, normalized);
      continue;
    }
    deduped.set(key, normalized);
  }
  const rows = [...deduped.values()];
  const totalValues = simpleMetricValues(month.days, rows, 'inflow.total.pv');
  const totalCollectedDates = [...buildCollectedDates(rows, 'inflow.total.pv')];
  const smartcall = SMARTCALL_ROWS.map((definition) => {
    const values = simpleMetricValues(month.days, rows, definition.metricCode);
    return {
      ...definition,
      values,
      total: definition.aggregation === 'average' ? averageValues(values) : sumOrNull(values),
      collectedDates: [...buildCollectedDates(rows, definition.metricCode)]
    };
  });
  return {
    month: month.month,
    startDate: month.startDate,
    endDate: month.endDate,
    days: month.days,
    dayLabels: month.days.map((day) => day.slice(8)),
    sections: {
      totalInflow: {
        metricCode: 'inflow.total.pv',
        label: '유입건수',
        values: totalValues,
        total: sumOrNull(totalValues),
        collectedDates: totalCollectedDates
      },
      smartcall,
      channels: buildDimensionRows(
        month.days,
        rows,
        'inflow.channel.pv',
        'channel',
        '기타',
        DEFAULT_CHANNEL_ORDER
      ),
      keywords: buildDimensionRows(month.days, rows, 'inflow.keyword.pv', 'keyword', '검색어없음'),
      hours: buildDimensionRows(
        month.days,
        rows,
        'inflow.hour.pv',
        'hour',
        '00',
        Array.from({ length: 24 }, (_, index) => String(index).padStart(2, '0'))
      )
    },
    diagnostics: { duplicateCount, warnings: duplicateWarnings }
  };
}
export { getSmartplaceOperationsTable };
