import { identifier } from './routes.js';
import { requireValue as check } from '../input.js';
import { expect } from '../resources/input.js';
const allowed = {
  117: 'placeId',
  118: 'placeSeq bookingBusinessId smartcallId siteIdentifier businessName',
  119: 'placeId source captureId capturedAt targetType request dateRange bookingBusinessId response extensionVersion',
  120: 'placeId parserVersion',
  121: 'placeId captureId targetType parseStatus receivedDate from to',
  122: 'placeId month metricCode',
  123: 'placeId startDate endDate periodType target normalizedRows apiCollection'
};
const sensitive =
  /cookie|authorization|token|secret|session|password|nid_|header|credential|api.?key|phone|email|__proto__|constructor|prototype/i;
const secretText = /(?:bearer\s+|(?:cookie|token|secret|password|authorization|nid_\w*)\s*[:=])/i;
const text = (v, max) =>
  typeof v === 'string' && v.length <= max && !/[\x00-\x1f]/.test(v) && !secretText.test(v);
const record = (v) => v && typeof v === 'object' && !Array.isArray(v);
function exact(v, fields) {
  check(record(v) && Object.keys(v).every((k) => fields.split(' ').includes(k)));
}
export const day = (v) =>
  typeof v === 'string' &&
  /^[1-9]\d{3}-\d\d-\d\d$/.test(v) &&
  Number.isFinite(Date.parse(v)) &&
  new Date(v).toISOString().slice(0, 10) === v;
function range(a, b) {
  check(day(a) && day(b) && a <= b && Date.parse(b) - Date.parse(a) <= 365 * 86400000);
}
export function clean(v, depth = 0) {
  check(depth <= 20);
  if (Array.isArray(v)) return v.map((item) => clean(item, depth + 1));
  if (record(v))
    return Object.fromEntries(
      Object.keys(v)
        .sort()
        .filter((k) => !sensitive.test(k) && !secretText.test(k))
        .map((k) => [k, clean(v[k], depth + 1)])
    );
  if (typeof v === 'string' && (secretText.test(v) || /^https?:.*[?#]/i.test(v))) return '[REDACTED]';
  check(typeof v !== 'number' || Number.isFinite(v));
  return v;
}
// Keep only the place report dimension. Never persist arbitrary URLs, headers or request parameters.
export function endpoint(url, target) {
  let dimensions;
  try {
    dimensions = new URL(url).searchParams.get('dimensions');
  } catch {
    check(false);
  }
  const u = new URL('https://smartplace.invalid/' + target);
  if (target === 'place' && dimensions) {
    check(/^[a-zA-Z_,]{1,150}$/.test(dimensions));
    u.searchParams.set('dimensions', dimensions);
  }
  return u.href;
}
const code = (v) => text(v, 150) && /^[a-zA-Z0-9_.:-]+$/.test(v);
const placeReports = [
  'place_daily_inflow',
  'place_inflow_channel',
  'place_inflow_keyword',
  'place_inflow_hour',
  'place_inflow_gender'
];
const sourceOf = (t) => (placeReports.includes(t) ? 'place' : t === 'report' ? 'booking' : t);
export function points(rows, target, start, end) {
  check(Array.isArray(rows) && rows.length <= 2000);
  const unique = new Map();
  for (const r of rows) {
    exact(
      r,
      'source category reportKey metricCode metricName defaultDimension unit valueScope metricDate segmentKey dimensionName dimensionValue metricValue ranking rawSource'
    );
    const {
      source,
      category,
      reportKey,
      metricCode,
      metricName,
      defaultDimension = null,
      unit = null,
      valueScope,
      metricDate = null,
      segmentKey = '',
      dimensionName = '',
      dimensionValue = '',
      metricValue,
      ranking = null
    } = r;
    check(
      (source === sourceOf(target) || (target === 'report' && source === 'report')) &&
        code(category) &&
        category.length <= 100 &&
        code(reportKey) &&
        code(metricCode) &&
        text(metricName, 200) &&
        metricName.trim()
    );
    check(
      (unit === null || text(unit, 50)) &&
        (defaultDimension === null || text(defaultDimension, 150)) &&
        text(segmentKey, 200) &&
        text(dimensionName, 150) &&
        text(dimensionValue, 500)
    );
    check(['daily', 'period_total', 'dimension'].includes(valueScope));
    if (metricDate !== null) check(day(metricDate) && metricDate >= start && metricDate <= end);
    if (valueScope === 'daily') check(metricDate);
    if (valueScope === 'period_total') check(metricDate === null);
    if (valueScope === 'dimension') check(dimensionName.trim() && dimensionValue.trim());
    check(
      Number.isFinite(metricValue) &&
        Math.abs(metricValue) < 1e14 &&
        (ranking === null || (Number.isInteger(ranking) && ranking >= 0 && ranking <= 2147483647))
    );
    const identity = [source, category, reportKey, metricCode];
    const axes = [valueScope, metricDate, segmentKey, dimensionName, dimensionValue];
    unique.set(JSON.stringify([...identity, ...axes]), {
      identity,
      definition: [metricName, defaultDimension, unit],
      axes,
      metricValue,
      ranking
    });
  }
  return [...unique.values()];
}
export function validate(n, x, id, actor) {
  exact(x, allowed[n]);
  const scope = (v) => {
    check(identifier(v));
    expect(
      actor.placeIds.some((p) => String(p) === String(v)),
      'FORBIDDEN',
      403
    );
    return String(v);
  };
  const placeId = scope(
    n === 118 ? id : (x.placeId ?? (n === 117 && actor.placeIds.length === 1 ? actor.placeIds[0] : undefined))
  );
  const result = { ...x, placeId };
  if (x.captureId !== undefined) check(code(x.captureId) && x.captureId.length <= 80);
  if (x.targetType !== undefined) check(['place', 'smartcall', 'report'].includes(x.targetType));
  switch (n) {
    case 118:
      if (x.placeSeq != null) scope(x.placeSeq);
      for (const k of ['bookingBusinessId', 'smartcallId']) if (x[k] != null) check(identifier(x[k]));
      if (x.siteIdentifier != null) check(code(x.siteIdentifier) && x.siteIdentifier.length <= 100);
      if (x.businessName != null) check(text(x.businessName, 200) && x.businessName.trim());
      break;
    case 119: {
      exact(x.dateRange, 'startDate endDate');
      range(x.dateRange.startDate, x.dateRange.endDate);
      check(
        x.source === 'chrome_extension' &&
          x.captureId &&
          x.targetType &&
          identifier(x.bookingBusinessId) &&
          code(x.extensionVersion) &&
          x.extensionVersion.length <= 50
      );
      check(
        text(x.capturedAt, 40) &&
          day(x.capturedAt.slice(0, 10)) &&
          /T.*(Z|[+-]\d\d:\d\d)$/.test(x.capturedAt) &&
          Number.isFinite(Date.parse(x.capturedAt))
      );
      check(
        record(x.request) && typeof x.request.url === 'string' && ['GET', 'POST'].includes(x.request.method)
      );
      check(
        record(x.response) &&
          Number.isInteger(x.response.status) &&
          x.response.status >= 100 &&
          x.response.status <= 599 &&
          (record(x.response.body) || Array.isArray(x.response.body))
      );
      result.request = { method: x.request.method, url: endpoint(x.request.url, x.targetType) };
      result.response = { status: x.response.status, body: clean(x.response.body) };
      break;
    }
    case 120:
      check(x.parserVersion === 1);
      break;
    case 121:
      if (x.parseStatus !== undefined)
        check(['received', 'pending', 'parsed', 'parse_failed', 'ignored'].includes(x.parseStatus));
      if (x.receivedDate !== undefined) check(day(x.receivedDate));
      if (x.from !== undefined || x.to !== undefined) range(x.from, x.to);
      break;
    case 122:
      check(text(x.month, 7) && day(x.month + '-01') && (x.metricCode === undefined || code(x.metricCode)));
      break;
    case 123: {
      range(x.startDate, x.endDate);
      check(
        ['daily', 'weekly', 'monthly', 'custom'].includes(x.periodType) &&
          ['place', 'smartcall', 'report', 'booking', 'review', ...placeReports].includes(x.target)
      );
      result.rows = points(x.normalizedRows, x.target, x.startDate, x.endDate);
      delete result.normalizedRows;
      const api = x.apiCollection;
      check(result.rows.length || api);
      check(new Set(result.rows.map((r) => JSON.stringify(r.identity))).size <= 100);
      if (api != null) {
        check(
          record(api) &&
            code(api.reportKey) &&
            ['GET', 'POST'].includes(api.requestMethod) &&
            ['success', 'partial', 'failed', 'pending'].includes(api.parseStatus)
        );
        check(
          api.httpStatus === null ||
            (Number.isInteger(api.httpStatus) && api.httpStatus >= 100 && api.httpStatus <= 599)
        );
        check(result.rows.every((r) => r.identity[2] === api.reportKey));
        check(
          !result.rows.length ||
            (api.parseStatus !== 'failed' && api.httpStatus >= 200 && api.httpStatus < 300)
        );
        result.apiCollection = {
          source: sourceOf(x.target),
          reportKey: api.reportKey,
          requestMethod: api.requestMethod,
          endpoint: endpoint(api.endpoint, sourceOf(x.target)),
          httpStatus: api.httpStatus,
          parseStatus: api.parseStatus,
          responseBody: clean(api.responseBody ?? null)
        };
      }
    }
  }
  return result;
}
