// Adapted from dandorak_web e8514ac, Smartplace normalization and monthly operations.
const normalizeDate = (value) => {
  const text = String(value ?? '').trim();
  const dashed = text.match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})/);
  if (dashed) return `${dashed[1]}-${dashed[2].padStart(2, '0')}-${dashed[3].padStart(2, '0')}`;
  const compact = text.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (compact) return `${compact[1]}-${compact[2]}-${compact[3]}`;
  return null;
};
const toFiniteNumber = (value) => {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string') return null;
  const text = value.replace(/,/g, '').trim();
  if (!/^-?\d+(\.\d+)?$/.test(text)) return null;
  const numeric = Number(text);
  return Number.isFinite(numeric) ? numeric : null;
};
const findObjectRows = (source, depth = 0) => {
  if (depth > 8 || source === null || source === void 0) return [];
  if (Array.isArray(source)) {
    const objectRows = source.filter((item) =>
      Boolean(item && typeof item === 'object' && !Array.isArray(item))
    );
    if (objectRows.length) return objectRows;
    return source.flatMap((item) => findObjectRows(item, depth + 1));
  }
  if (typeof source !== 'object') return [];
  return Object.values(source).flatMap((value) => findObjectRows(value, depth + 1));
};
const getRecordNumber = (record, key) => toFiniteNumber(record[key]);
const getRecordText = (record, key) => {
  const value = record[key];
  if (value === null || value === void 0) return null;
  if (typeof value === 'string' || typeof value === 'number') return String(value);
  return null;
};
const PLACE_REPORT_DEFINITIONS = {
  place_daily_inflow: {
    reportKey: 'place-daily-inflow',
    metricCode: 'inflow.total.pv',
    metricName: '유입건수',
    defaultDimension: null,
    dimensionName: ''
  },
  place_inflow_channel: {
    reportKey: 'place-inflow-channel',
    metricCode: 'inflow.channel.pv',
    metricName: '유입 채널',
    defaultDimension: 'channel',
    dimensionName: 'channel'
  },
  place_inflow_keyword: {
    reportKey: 'place-inflow-keyword',
    metricCode: 'inflow.keyword.pv',
    metricName: '유입 키워드',
    defaultDimension: 'keyword',
    dimensionName: 'keyword'
  },
  place_inflow_hour: {
    reportKey: 'place-inflow-hour',
    metricCode: 'inflow.hour.pv',
    metricName: '시간대별 유입',
    defaultDimension: 'hour',
    dimensionName: 'hour'
  },
  place_inflow_gender: {
    reportKey: 'place-inflow-gender',
    metricCode: 'inflow.gender.pv',
    metricName: '성별 유입',
    defaultDimension: 'gender',
    dimensionName: 'gender'
  }
};
const dateValueFromRow = (row, fallbackDate = null) =>
  normalizeDate(row.date_time ?? row.date ?? row.dt ?? row.ymd ?? row.baseDate ?? row.statDate) ??
  fallbackDate;
const hourValueFromRow = (row) => {
  const raw = getRecordText(row, 'hour_all') ?? getRecordText(row, 'hour') ?? getRecordText(row, 'time');
  const numeric = String(raw ?? '').match(/\d{1,2}/)?.[0];
  return numeric ? numeric.padStart(2, '0') : null;
};
const genderValueFromRow = (row) => {
  const raw = getRecordText(row, 'gender') ?? getRecordText(row, 'gender_all');
  if (raw === 'm' || raw === 'M' || raw === 'male' || raw === '남') return '남자';
  if (raw === 'f' || raw === 'F' || raw === 'female' || raw === '여') return '여자';
  return raw || null;
};
const normalizePlaceReport = (request, data, fallbackDate = null) => {
  const rows = findObjectRows(data);
  const definition = PLACE_REPORT_DEFINITIONS[request.target];
  if (request.target === 'place_inflow_gender') {
    const totals = /* @__PURE__ */ new Map();
    rows.forEach((row) => {
      const value = getRecordNumber(row, request.metrics);
      const metricDate = dateValueFromRow(row, fallbackDate);
      const gender = genderValueFromRow(row);
      if (value === null || !metricDate || !gender) return;
      const key = `${metricDate}
${gender}`;
      const previous = totals.get(key);
      totals.set(key, { metricDate, gender, value: (previous?.value ?? 0) + value });
    });
    return [...totals.values()].map((item) => ({
      source: 'place',
      category: 'inflow',
      reportKey: definition.reportKey,
      metricCode: definition.metricCode,
      metricName: definition.metricName,
      defaultDimension: definition.defaultDimension,
      unit: 'count',
      valueScope: 'daily',
      metricDate: item.metricDate,
      segmentKey: '',
      dimensionName: definition.dimensionName,
      dimensionValue: item.gender,
      metricValue: item.value,
      ranking: null,
      rawSource: `bizadvisor:${request.useIndex}:${request.dimensions}`
    }));
  }
  const normalized = rows.flatMap((row, index) => {
    const value = getRecordNumber(row, request.metrics);
    if (value === null) return [];
    const metricDate = dateValueFromRow(row, fallbackDate);
    if (!metricDate) return [];
    let dimensionValue = '';
    if (definition.dimensionName === 'channel')
      dimensionValue = getRecordText(row, 'mapped_channel_name') ?? getRecordText(row, 'channel') ?? '';
    if (definition.dimensionName === 'keyword')
      dimensionValue = getRecordText(row, 'ref_keyword') ?? getRecordText(row, 'keyword') ?? '검색어없음';
    if (definition.dimensionName === 'hour') dimensionValue = hourValueFromRow(row) ?? '';
    if (definition.dimensionName && !dimensionValue.trim()) return [];
    return [
      {
        source: 'place',
        category: 'inflow',
        reportKey: definition.reportKey,
        metricCode: definition.metricCode,
        metricName: definition.metricName,
        defaultDimension: definition.defaultDimension,
        unit: 'count',
        valueScope: 'daily',
        metricDate,
        segmentKey: '',
        dimensionName: definition.dimensionName,
        dimensionValue,
        metricValue: value,
        ranking: definition.dimensionName
          ? (getRecordNumber(row, 'ranking') ?? getRecordNumber(row, 'rank') ?? index + 1)
          : null,
        rawSource: `bizadvisor:${request.useIndex}:${request.dimensions}`
      }
    ];
  });
  return normalized.filter((row) => Number.isFinite(row.metricValue));
};
const SMARTCALL_METRICS = ['attempt', 'success', 'missed', 'over_10s', 'under_10s', 'average'];
const SMARTCALL_METRIC_DEFINITIONS = {
  attempt: ['call.attempt', '전화 시도', 'count'],
  success: ['call.success', '연결 성공', 'count'],
  missed: ['call.missed', '부재중', 'count'],
  over_10s: ['call.over_10s', '10초 이상 통화', 'count'],
  under_10s: ['call.under_10s', '10초 미만 통화', 'count'],
  average: ['call.average_seconds', '평균 통화시간', 'second']
};
const normalizeSmartcallReport = (data) => {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return [];
  const rows = [];
  for (const [segmentKey, segmentValue] of Object.entries(data)) {
    if (segmentKey !== 'all') continue;
    if (!segmentValue || typeof segmentValue !== 'object' || Array.isArray(segmentValue)) continue;
    const segment = segmentValue;
    const pushMetric = (
      metricCode,
      value,
      valueScope,
      metricDate,
      dimensionName = '',
      dimensionValue = '',
      ranking = null
    ) => {
      const metricValue = toFiniteNumber(value);
      if (metricValue === null) return;
      const definition = SMARTCALL_METRIC_DEFINITIONS[metricCode];
      rows.push({
        source: 'smartcall',
        category: 'call',
        reportKey: 'smartcall-extension',
        metricCode: definition?.[0] ?? metricCode,
        metricName: definition?.[1] ?? metricCode,
        defaultDimension: null,
        unit: definition?.[2] ?? 'count',
        valueScope,
        metricDate,
        segmentKey: '',
        dimensionName,
        dimensionValue,
        metricValue,
        ranking,
        rawSource: `smartcall:${segmentKey}`
      });
    };
    const dailyRows = Array.isArray(segment.data) ? segment.data : [];
    dailyRows.forEach((item) => {
      if (!item || typeof item !== 'object') return;
      const record = item;
      const metricDate = normalizeDate(record.date);
      if (!metricDate) return;
      SMARTCALL_METRICS.forEach((metric) => pushMetric(metric, record[metric], 'daily', metricDate));
    });
  }
  return rows;
};
const operationFromPlaceUrl = (requestUrl) => {
  try {
    const url = new URL(requestUrl);
    const dimensions = url.searchParams.get('dimensions') || '';
    const useIndex = url.searchParams.get('useIndex') || '';
    if (
      dimensions === 'mapped_channel_name' ||
      (dimensions.includes('date_time') && dimensions.includes('mapped_channel_name'))
    )
      return {
        target: 'place_inflow_channel',
        reportKey: 'place-inflow-channel',
        metricName: '유입 채널',
        dimensionName: 'channel',
        useIndex
      };
    if (
      dimensions === 'ref_keyword' ||
      (dimensions.includes('date_time') && dimensions.includes('ref_keyword'))
    )
      return {
        target: 'place_inflow_keyword',
        reportKey: 'place-inflow-keyword',
        metricName: '유입 키워드',
        dimensionName: 'keyword',
        useIndex
      };
    if (dimensions === 'age_bucket_all,gender')
      return {
        target: 'place_inflow_gender',
        reportKey: 'place-inflow-gender',
        metricName: '성별 유입',
        dimensionName: 'gender',
        useIndex
      };
    if ((dimensions.includes('date_time') && /hour/i.test(dimensions)) || dimensions === 'hour_all')
      return {
        target: 'place_inflow_hour',
        reportKey: 'place-inflow-hour',
        metricName: '시간대별 유입',
        dimensionName: 'hour',
        useIndex
      };
    if (dimensions === 'date_time')
      return {
        target: 'place_daily_inflow',
        reportKey: 'place-daily-inflow',
        metricName: '유입건수',
        dimensionName: '',
        useIndex
      };
  } catch (_error) {
    return null;
  }
  return null;
};
export { normalizePlaceReport, normalizeSmartcallReport, operationFromPlaceUrl };
