import { createHash } from 'node:crypto';
import { InputError, requireValue as check } from '../input.js';
import { expect, Problem } from '../resources/input.js';
import { command } from '../resources/commands.js';
import { snapshot } from '../queries/context.js';
import { business, configure, save, metrics } from './storage.js';
import { normalizePlaceReport, normalizeSmartcallReport, operationFromPlaceUrl } from './parse.js';
import { getSmartplaceOperationsTable } from './query.js';
import { validate, points, endpoint, clean } from './input.js';
export { checkSchema } from './storage.js';
async function receive(c, x) {
  const {
    captureId,
    source,
    targetType,
    extensionVersion,
    capturedAt,
    placeId,
    bookingBusinessId,
    dateRange,
    request,
    response
  } = x;
  const fields = [
    captureId,
    source,
    targetType,
    extensionVersion,
    new Date(capturedAt),
    placeId,
    String(bookingBusinessId),
    dateRange.startDate,
    dateRange.endDate,
    request.url,
    request.method,
    response.status,
    JSON.stringify(response.body)
  ];
  const hash = createHash('sha256').update(JSON.stringify(fields)).digest('hex');
  const [[old]] = await c.execute(
    'SELECT id,payload_hash,parse_status FROM sp_extension_raw_import WHERE capture_id=? FOR UPDATE',
    [captureId]
  );
  if (old) {
    expect(old.payload_hash === hash, 'CAPTURE_CONFLICT', 409);
    return { id: old.id, duplicated: true, parseStatus: old.parse_status };
  }
  const [result] = await c.execute(
    `INSERT INTO sp_extension_raw_import(capture_id,source,target_type,extension_version,captured_at,place_id,booking_business_id,start_date,end_date,request_url,request_method,response_status,response_body_json,payload_hash,parse_status)
 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,'received')`,
    [...fields, hash]
  );
  return { id: result.insertId, duplicated: false, parseStatus: 'received' };
}
async function parse(c, b, id) {
  const [[row]] = await c.execute(
    'SELECT * FROM sp_extension_raw_import WHERE id=? AND place_id=? FOR UPDATE',
    [id, b.placeId]
  );
  expect(row);
  if (row.parse_status === 'parsed') return { id, parseStatus: 'parsed', duplicated: true };
  expect(row.parse_status !== 'ignored', 'IGNORED_CAPTURE', 409);
  expect(!b.bookingBusinessId || row.booking_business_id === b.bookingBusinessId, 'BUSINESS_CHANGED', 409);
  const {
    target_type: target,
    response_body_json: raw,
    request_url: original,
    start_date: startDate,
    end_date: endDate
  } = row;
  let rows, body, url, operation;
  try {
    body = clean(raw);
    url = endpoint(original, target);
    operation = target === 'place' && operationFromPlaceUrl(url);
    check(row.response_status >= 200 && row.response_status < 300);
    const normalized =
      target === 'smartcall'
        ? normalizeSmartcallReport(body)
        : operation
          ? normalizePlaceReport(
              { ...operation, metrics: 'pv', dimensions: new URL(url).searchParams.get('dimensions') },
              body,
              startDate
            )
          : [];
    check(target === 'report' || normalized.length);
    rows = points(normalized, target, startDate, endDate);
  } catch (e) {
    if (!(e instanceof InputError)) throw e;
    await c.execute(
      "UPDATE sp_extension_raw_import SET parse_status='parse_failed',parse_error='INVALID_REPORT' WHERE id=?",
      [id]
    );
    return { id, parseStatus: 'parse_failed', error: 'INVALID_REPORT' };
  }
  const apiCollection = {
    source: target === 'report' ? 'booking' : target,
    reportKey: operation?.reportKey ?? (target === 'report' ? 'bookingStatistics' : 'smartcall-extension'),
    endpoint: url,
    requestMethod: row.request_method,
    httpStatus: row.response_status,
    parseStatus: rows.length ? 'success' : 'pending',
    responseBody: body
  };
  const saveSummary = await save(c, b.id, {
    target,
    periodType: 'custom',
    startDate,
    endDate,
    rows,
    apiCollection
  });
  await c.execute("UPDATE sp_extension_raw_import SET parse_status='parsed',parse_error=NULL WHERE id=?", [
    id
  ]);
  return { id, parseStatus: 'parsed', saveSummary };
}
async function history(c, x) {
  const conditions = ['place_id=?'],
    params = [x.placeId];
  for (const [k, clause] of Object.entries({
    captureId: 'capture_id=?',
    targetType: 'target_type=?',
    parseStatus: 'parse_status=?',
    receivedDate: 'DATE(received_at)=?',
    from: 'received_at>=?',
    to: 'received_at<DATE_ADD(?,INTERVAL 1 DAY)'
  })) {
    if (x[k] !== undefined) {
      conditions.push(clause);
      params.push(x[k]);
    }
  }
  return (
    await c.execute(
      `SELECT id,capture_id captureId,source,target_type targetType,extension_version extensionVersion,captured_at capturedAt,received_at receivedAt,place_id placeId,booking_business_id bookingBusinessId,start_date startDate,end_date endDate,request_method requestMethod,response_status responseStatus,payload_hash payloadHash,parse_status parseStatus,IF(parse_error IS NULL,NULL,'INVALID_REPORT') parseError FROM sp_extension_raw_import WHERE ${conditions.join(' AND ')} ORDER BY received_at DESC,id DESC LIMIT 100`,
      params
    )
  )[0];
}
async function write(c, n, x, id) {
  await c.query("SET SESSION time_zone='+00:00'");
  if (n === 118) return configure(c, x);
  let b = await business(c, x.placeId);
  if (!b && n === 123) {
    await configure(c, { placeId: x.placeId });
    b = await business(c, x.placeId);
  }
  expect(b);
  if (n === 120) return parse(c, b, id);
  if (n === 119) {
    expect(
      !b.bookingBusinessId || String(x.bookingBusinessId) === b.bookingBusinessId,
      'BUSINESS_CHANGED',
      409
    );
    return receive(c, x);
  }
  return save(c, b.id, x);
}
export function marketingHandler(pool) {
  return async (route, actor, path, raw, key) => {
    const id = Number(route.path.exec(path)[1] ?? 0),
      n = Number(route.id.slice(1)),
      x = validate(n, raw, id, actor);
    if (!route.write)
      return {
        status: 200,
        data: await snapshot(pool, (c) => {
          if (n === 117) return business(c, x.placeId);
          if (n === 121) return history(c, x);
          return x.metricCode ? metrics(c, x) : getSmartplaceOperationsTable(x.month, x.placeId);
        })
      };
    check(typeof key === 'string' && /^[a-zA-Z0-9_-]{16,128}$/.test(key));
    return command(
      pool,
      actor,
      key,
      route.id,
      { id, x },
      async (c) => {
        try {
          return await write(c, n, x, id);
        } catch (e) {
          if (
            [
              'ER_CHECK_CONSTRAINT_VIOLATED',
              'ER_TRUNCATED_WRONG_VALUE',
              'ER_WARN_DATA_OUT_OF_RANGE'
            ].includes(e.code)
          )
            throw new Problem(422, 'INVALID_COLLECTION');
          throw e;
        }
      },
      { serializable: true }
    );
  };
}
