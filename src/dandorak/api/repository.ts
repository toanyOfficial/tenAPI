import { Injectable, NotFoundException } from '@nestjs/common';
import { RowDataPacket } from 'mysql2';
import { MysqlDatabase, SqlSession, BoundValue } from '../../database/mysql';
import schemas from '../../database/entities/schema.json';
import { JsonValue } from '../domain/idempotency';
import { version } from './validation';
export type Row = RowDataPacket & Record<string, unknown>;
export function json(value: unknown): JsonValue {
  if (typeof value === 'string') return JSON.parse(value) as JsonValue;
  return value as JsonValue;
}
export function project(row: Row, fields: readonly string[]): Record<string, JsonValue> {
  const out: Record<string, JsonValue> = {};
  for (const field of fields) {
    let value = row[field] as unknown;
    // Unknown JSON documents are returned as encoded JSON text; do not parse/rewrite their structure or numbers.
    out[field] =
      value === null || value === undefined
        ? null
        : typeof value === 'string' &&
            /(_at$|^order_date$)/.test(field) &&
            /^\d{4}-\d\d-\d\d /.test(value)
          ? value.replace(' ', 'T') +
            (field === 'order_date'
              ? 'Z'
              : ['pickup_ready_at', 'requested_at', 'scheduled_at'].includes(field)
                ? '+09:00'
                : '')
          : (value as JsonValue);
  }
  return out;
}
@Injectable()
export class BusinessRepository {
  constructor(readonly db: MysqlDatabase) {}
  rows(sql: string, values: readonly BoundValue[] = [], session?: SqlSession): Promise<Row[]> {
    return session
      ? session.query<Row[]>(sql, values)
      : this.db.session((s) => s.query<Row[]>(sql, values));
  }
  async one(sql: string, values: readonly BoundValue[], session?: SqlSession): Promise<Row> {
    const rows = await this.rows(sql, values, session);
    if (!rows[0]) throw new NotFoundException();
    return rows[0];
  }
  async paged(
    sql: string,
    countSql: string,
    values: readonly BoundValue[],
    page: number,
    pageSize: number,
    session?: SqlSession
  ) {
    const rows = await this.rows(
      sql + ' LIMIT ? OFFSET ?',
      [...values, pageSize, (page - 1) * pageSize],
      session
    );
    const counts = await this.rows(countSql, values, session);
    return { rows, page, pageSize, total: String(counts[0]?.total ?? '0') };
  }
  private identifiers(table: string, fields: string[]): void {
    const schema = schemas.find((s) => s.tableName === table);
    if (!schema || !fields.length || fields.some((field) => !Object.hasOwn(schema.columns, field)))
      throw new Error('Invalid static repository mapping');
  }
  async update(
    table: string,
    key: string,
    value: string,
    fields: Record<string, BoundValue>,
    session: SqlSession
  ): Promise<void> {
    const keys = Object.keys(fields);
    this.identifiers(table, [key, ...keys]);
    if (!keys.length) return;
    await this.rows(
      'UPDATE `' +
        table +
        '` SET ' +
        keys.map((k) => '`' + k + '` = ?').join(',') +
        ' WHERE `' +
        key +
        '` = ?',
      [...keys.map((k) => fields[k]!), value],
      session
    );
  }
  async insert(
    table: string,
    fields: Record<string, BoundValue>,
    session: SqlSession
  ): Promise<string> {
    const keys = Object.keys(fields);
    this.identifiers(table, keys);
    await this.rows(
      'INSERT INTO `' +
        table +
        '` (' +
        keys.map((k) => '`' + k + '`').join(',') +
        ') VALUES (' +
        keys.map(() => '?').join(',') +
        ')',
      keys.map((k) => fields[k]!),
      session
    );
    const result = await this.one('SELECT CAST(LAST_INSERT_ID() AS CHAR) AS id', [], session);
    return String(result.id);
  }
  async header(orderId: string, session?: SqlSession, lock = false): Promise<Row> {
    return this.one(
      'SELECT * FROM dandorak_order_header WHERE id = ?' + (lock ? ' FOR UPDATE' : ''),
      [orderId],
      session
    );
  }
  async order(orderId: string, session?: SqlSession, lock = false) {
    const header = await this.header(orderId, session, lock);
    header._marketingResults = await this.rows(
      'SELECT * FROM marketing_result WHERE order_id=? ORDER BY id',
      [orderId],
      session
    );
    const details = await this.rows(
      'SELECT * FROM dandorak_order_detail WHERE header_id = ? ORDER BY id',
      [orderId],
      session
    );
    const quotes = await this.rows(
      'SELECT * FROM dandorak_quote_header WHERE order_header_id = ? ORDER BY id',
      [orderId],
      session
    );
    const quoteLines = await this.rows(
      'SELECT d.* FROM dandorak_quote_detail d JOIN dandorak_quote_header q ON q.id=d.quote_header_id WHERE q.order_header_id=? ORDER BY d.id',
      [orderId],
      session
    );
    for (const quote of quotes)
      quote._lines = quoteLines.filter((line) => String(line.quote_header_id) === String(quote.id));
    const payments = await this.rows(
      'SELECT * FROM order_payment_request WHERE order_id = ? ORDER BY id',
      [orderId],
      session
    );
    return {
      header,
      details,
      quotes,
      payments,
      version: version([header, details, quotes, payments]),
    };
  }
}
/** Private repository helper. Identifiers are supplied only by fixed domain implementations,
 * checked against the supplied DDL, and are never accepted as API input. */
