import { expect } from '../resources/input.js';
// Verify existing tables before listening. There is no runtime DDL.
export async function checkSchema(pool) {
  const keys = {
    sp_business: 'place_id',
    sp_extension_raw_import: 'capture_id',
    sp_period: 'business_id,period_type,start_date,end_date',
    sp_metric: 'source,category,report_key,metric_code',
    sp_metric_value: 'period_id,metric_id,value_scope,metric_date_key,dimension_key'
  };
  const [indexes] =
    await pool.query(`SELECT table_name AS tbl,GROUP_CONCAT(column_name ORDER BY seq_in_index) AS cols
 FROM information_schema.statistics WHERE table_schema=DATABASE() AND non_unique=0 GROUP BY table_name,index_name`);
  for (const [table, cols] of Object.entries(keys))
    if (!indexes.some((r) => r.tbl === table && r.cols === cols)) throw Error('Missing marketing key');
  await pool.query('SELECT period_id,response_body,parse_status FROM sp_api_collection LIMIT 0');
  await pool.query('SELECT request_hash,outcome FROM tenapi_operation_receipts LIMIT 0');
}
export async function business(c, placeId) {
  const [[row]] = await c.execute(
    `SELECT id,CAST(place_id AS CHAR) placeId,CAST(booking_business_id AS CHAR) bookingBusinessId,CAST(smartcall_id AS CHAR) smartcallId,bizadvisor_site_id siteIdentifier,business_name businessName FROM sp_business WHERE place_id=?`,
    [placeId]
  );
  return row ?? null;
}
export async function configure(c, x) {
  const {
    placeId,
    placeSeq,
    bookingBusinessId = null,
    smartcallId = null,
    siteIdentifier = null,
    businessName = null
  } = x;
  const [existing] = await c.execute(
    'SELECT id,place_id FROM sp_business WHERE place_id IN (?,?) ORDER BY id FOR UPDATE',
    [placeId, placeSeq ?? placeId]
  );
  const current = existing.find((row) => String(row.place_id) === placeId) ?? existing[0];
  const fields = [placeId, bookingBusinessId, smartcallId, siteIdentifier, businessName];
  // A collision on a secondary unique key must never update a different business.
  if (current) {
    await c.execute(
      `UPDATE sp_business SET place_id=?,booking_business_id=COALESCE(?,booking_business_id),
 smartcall_id=COALESCE(?,smartcall_id),bizadvisor_site_id=COALESCE(?,bizadvisor_site_id),business_name=COALESCE(?,business_name) WHERE id=?`,
      [...fields, current.id]
    );
  } else
    await c.execute(
      'INSERT INTO sp_business(place_id,booking_business_id,smartcall_id,bizadvisor_site_id,business_name) VALUES(?,?,?,?,?)',
      fields
    );
  return { id: (await business(c, placeId)).id };
}
// DB199. Reconnect only this business's values. Conflicts roll back the target.
async function remap(c, businessId) {
  const [legacy] = await c.execute(
    `SELECT DISTINCT m.id,m.metric_code,m.metric_name,m.default_dimension,m.unit
 FROM sp_metric m JOIN sp_metric_value v ON m.id=v.metric_id JOIN sp_period p ON p.id=v.period_id
 WHERE p.business_id=? AND m.source='place' AND m.category='inflow' AND m.metric_code LIKE 'data.bookingStatistics.%' ORDER BY m.id`,
    [businessId]
  );
  for (const row of legacy) {
    const [canonical] = await c.execute(
      `INSERT INTO sp_metric(source,category,report_key,metric_code,metric_name,default_dimension,unit)
 VALUES('booking','booking','bookingStatistics',?,?,?,?) ON DUPLICATE KEY UPDATE id=LAST_INSERT_ID(id)`,
      [row.metric_code, row.metric_name, row.default_dimension, row.unit]
    );
    await c.execute(
      'UPDATE sp_metric_value v JOIN sp_period p ON p.id=v.period_id SET v.metric_id=? WHERE v.metric_id=? AND p.business_id=?',
      [canonical.insertId, row.id, businessId]
    );
    await c.execute(
      'DELETE FROM sp_metric WHERE id=? AND NOT EXISTS (SELECT 1 FROM sp_metric_value WHERE metric_id=?)',
      [row.id, row.id]
    );
  }
}
export async function save(c, businessId, x) {
  const { periodType, startDate, endDate, rows, apiCollection: api, target } = x;
  await remap(c, businessId);
  const [period] = await c.execute(
    `INSERT INTO sp_period(business_id,period_type,start_date,end_date) VALUES(?,?,?,?)
 ON DUPLICATE KEY UPDATE id=LAST_INSERT_ID(id),collected_at=NOW()`,
    [businessId, periodType, startDate, endDate]
  );
  const periodId = period.insertId;
  if (api)
    await c.execute(
      `INSERT INTO sp_api_collection(business_id,period_id,source,report_key,endpoint,request_method,request_params,request_headers,response_body,http_status,parse_status)
 VALUES(?,?,?,?,?,?,'{}','{}',?,?,?)`,
      [
        businessId,
        periodId,
        api.source,
        api.reportKey,
        api.endpoint,
        api.requestMethod,
        JSON.stringify(api.responseBody),
        api.httpStatus,
        api.parseStatus
      ]
    );
  const summary = {
    businessId,
    periodId,
    target,
    metricCount: rows.length,
    insertedCount: 0,
    updatedCount: 0,
    unchangedCount: 0,
    failedCount: api?.parseStatus === 'failed' ? 1 : 0
  };
  const groups = new Map();
  for (const r of rows) {
    const key = JSON.stringify(r.identity);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  for (const group of groups.values()) {
    const { identity, definition } = group[0];
    const [metric] = await c.execute(
      `INSERT INTO sp_metric(source,category,report_key,metric_code,metric_name,default_dimension,unit)
 VALUES(?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE id=LAST_INSERT_ID(id),metric_name=VALUES(metric_name),
 default_dimension=COALESCE(VALUES(default_dimension),default_dimension),unit=COALESCE(VALUES(unit),unit)`,
      [...identity, ...definition]
    );
    const [previous] = await c.execute(
      `SELECT value_scope,metric_date,segment_key,dimension_name,dimension_value,metric_value,ranking
 FROM sp_metric_value WHERE period_id=? AND metric_id=?`,
      [periodId, metric.insertId]
    );
    const old = new Map(
      previous.map((r) => [
        JSON.stringify([r.value_scope, r.metric_date, r.segment_key, r.dimension_name, r.dimension_value]),
        r
      ])
    );
    for (const r of group) {
      const prior = old.get(JSON.stringify(r.axes));
      if (!prior) summary.insertedCount++;
      else if (
        prior.metric_value !== null &&
        Number(prior.metric_value) === r.metricValue &&
        prior.ranking === r.ranking
      )
        summary.unchangedCount++;
      else summary.updatedCount++;
    }
    for (let i = 0; i < group.length; i += 250) {
      const batch = group.slice(i, i + 250);
      await c.execute(
        `INSERT INTO sp_metric_value(period_id,metric_id,value_scope,metric_date,segment_key,dimension_name,dimension_value,metric_value,ranking)
 VALUES ${batch.map(() => '(?,?,?,?,?,?,?,?,?)').join(',')} ON DUPLICATE KEY UPDATE metric_value=VALUES(metric_value),ranking=VALUES(ranking),updated_at=NOW()`,
        batch.flatMap((r) => [periodId, metric.insertId, ...r.axes, r.metricValue, r.ranking])
      );
    }
  }
  return { ...summary, upsertedCount: rows.length };
}
export async function metrics(c, x) {
  const [rows] = await c.execute(
    `SELECT m.source,m.category,m.report_key reportKey,m.metric_code metricCode,m.unit,v.metric_date metricDate,
 v.value_scope valueScope,v.segment_key segmentKey,v.dimension_name dimensionName,v.dimension_value dimensionValue,v.metric_value metricValue,v.ranking
 FROM sp_metric_value v JOIN sp_metric m ON m.id=v.metric_id JOIN sp_period p ON p.id=v.period_id JOIN sp_business b ON b.id=p.business_id
 WHERE b.place_id=? AND m.metric_code=? AND p.start_date<=LAST_DAY(?) AND p.end_date>=? AND (v.metric_date IS NULL OR v.metric_date BETWEEN ? AND LAST_DAY(?))
 ORDER BY v.metric_date,v.id LIMIT 5001`,
    [x.placeId, x.metricCode, ...Array(4).fill(x.month + '-01')]
  );
  expect(rows.length <= 5000, 'TOO_MANY_VALUES', 422);
  return rows.map((r) => ({ ...r, metricValue: r.metricValue === null ? null : Number(r.metricValue) }));
}
