import { ConflictException, Injectable, UnprocessableEntityException } from '@nestjs/common';
import { SqlSession } from '../../database/mysql';
import { BusinessRepository, Row } from './repository';
import { version, z, id, date, pageFields } from './validation';
export const sourceType = z.enum(['quote', 'card', 'tax', 'remain']);
export const sourceRef = z.object({ type: sourceType, id }).strict();
export type SourceRef = z.infer<typeof sourceRef>;
export const sourceQuery = z
  .object({ from: date, to: date, ...pageFields })
  .strict()
  .refine((x) => x.to >= x.from && Date.parse(x.to) - Date.parse(x.from) <= 366 * 86400000);
export const sourceView = z
  .object({
    type: sourceType,
    id: z.string(),
    side: z.enum(['LEFT', 'RIGHT']),
    amount: z.string(),
    date: z.string().nullable(),
    status: z.string(),
    groupId: z.string().nullable(),
    version: z.string(),
  })
  .strict();
export interface Source extends z.infer<typeof sourceView> {
  raw: Row;
  origin: 'quote' | 'card' | 'tax';
}
// Closed repository mapping. A request can never supply SQL identifiers.
const specs = {
  quote: {
    table: 'dandorak_quote_header',
    amount: 'final_amount',
    date: 'created_at',
    column: 'quote_id',
  },
  card: {
    table: 'card_approval_details',
    amount: 'approval_amount',
    date: 'transaction_date',
    column: 'card_id',
  },
  tax: { table: 'tax_invoice_sales', amount: 'total_amount', date: 'write_date', column: 'tax_id' },
  remain: { table: 'settle_remained', amount: 'amount', date: 'created_at', column: 'remain_id' },
} as const;
export function won(raw: unknown): bigint {
  const text = String(raw ?? '');
  if (!/^\d+(?:\.0{1,2})?$/.test(text)) throw new UnprocessableEntityException();
  return BigInt(text.split('.')[0]!);
}
export const refKey = (r: SourceRef) => r.type + ':' + r.id;
export const publicSource = (s: Source) => ({
  type: s.type,
  id: s.id,
  side: s.side,
  amount: s.amount,
  date: s.date,
  status: s.status,
  groupId: s.groupId,
  version: s.version,
});
@Injectable()
export class MappingRepository {
  constructor(readonly repo: BusinessRepository) {}
  async source(ref: SourceRef, sql?: SqlSession, allowCancelled = false): Promise<Source> {
    const spec = specs[ref.type];
    const row = await this.repo.one(
      'SELECT * FROM ' + spec.table + ' WHERE id=?' + (sql ? ' FOR UPDATE' : ''),
      [ref.id],
      sql
    );
    let sourceDate = row[spec.date] ? String(row[spec.date]).replace(' ', 'T') : null;
    if (ref.type === 'quote') {
      const h = await this.repo.header(String(row.order_header_id), sql);
      sourceDate = new Date(Date.parse(String(h.order_date).replace(' ', 'T') + 'Z') + 9 * 3600000)
        .toISOString()
        .replace('Z', '+09:00');
      if (!allowCancelled && Number(h.cancel_yn)) throw new ConflictException();
    } else if (!allowCancelled && ref.type !== 'remain' && Number(row.cancel_yn))
      throw new ConflictException();
    const maps = await this.repo.rows(
      'SELECT * FROM dandorak_payment_order_map WHERE ' + spec.column + '=?',
      [ref.id],
      sql
    );
    if (maps.length > 1) throw new ConflictException();
    const origin = ref.type === 'remain' ? row.source_table : ref.type;
    const amount = won(row[spec.amount]);
    if (amount <= 0n) throw new UnprocessableEntityException();
    return {
      ...ref,
      raw: row,
      origin,
      side: origin === 'quote' ? 'LEFT' : 'RIGHT',
      amount: amount.toString(),
      date: sourceDate,
      status: String(row.status),
      groupId: maps[0] ? String(maps[0].group_id) : null,
      version: version([row, maps]),
    };
  }
  async group(groupId: string, sql?: SqlSession) {
    return this.repo.rows(
      'SELECT * FROM dandorak_payment_order_map WHERE group_id=? ORDER BY id' +
        (sql ? ' FOR UPDATE' : ''),
      [groupId],
      sql
    );
  }
  refs(rows: Row[]): SourceRef[] {
    return rows.map((r) => {
      for (const type of sourceType.options) {
        const value = r[specs[type].column];
        if (value !== null && value !== undefined) return { type, id: String(value) };
      }
      throw new ConflictException();
    });
  }
  async sources(refs: SourceRef[], sql?: SqlSession) {
    if (new Set(refs.map(refKey)).size !== refs.length) throw new UnprocessableEntityException();
    const result: Source[] = [];
    // Stable row-lock order across workers.
    for (const ref of [...refs].sort((a, b) => refKey(a).localeCompare(refKey(b))))
      result.push(await this.source(ref, sql));
    return result;
  }
  async search(q: z.infer<typeof sourceQuery>, remains: boolean) {
    const result: Source[] = [];
    for (const type of sourceType.options) {
      if (type === 'remain' && !remains) continue;
      const spec = specs[type];
      const rows = await this.searchIds(type, q.from, q.to, false);
      if (rows.length > 1000) throw new UnprocessableEntityException();
      for (const row of rows) {
        try {
          result.push(await this.source({ type, id: String(row.id) }));
        } catch (e) {
          if (e instanceof ConflictException || e instanceof UnprocessableEntityException) continue;
          throw e;
        }
      }
    }
    const rows = result.sort((a, b) => refKey(a).localeCompare(refKey(b)));
    return {
      page: q.page,
      pageSize: q.pageSize,
      total: String(rows.length),
      rows: rows.slice((q.page - 1) * q.pageSize, q.page * q.pageSize).map(publicSource),
    };
  }
  async searchIds(
    type: SourceRef['type'],
    from: string,
    to: string,
    initialOnly: boolean,
    sql?: SqlSession
  ) {
    const spec = specs[type];
    const table =
      type === 'quote'
        ? 'dandorak_quote_header s JOIN dandorak_order_header h ON h.id=s.order_header_id'
        : spec.table + ' s';
    const day = type === 'quote' ? "CONVERT_TZ(h.order_date,'+00:00','+09:00')" : 's.' + spec.date;
    const condition =
      type === 'remain'
        ? "s.status='uncomplete'"
        : (initialOnly ? "s.status='initial'" : "s.status IN ('initial','partially_complete')") +
          (type === 'quote' ? ' AND h.cancel_yn=0' : ' AND s.cancel_yn=0');
    return this.repo.rows(
      'SELECT s.id FROM ' +
        table +
        ' WHERE ' +
        day +
        '>=? AND ' +
        day +
        '<DATE_ADD(?,INTERVAL 1 DAY) AND ' +
        condition +
        ' ORDER BY s.id LIMIT 1001',
      [from, to],
      sql
    );
  }
  async mappingPage(q: z.infer<typeof sourceQuery>) {
    const sql =
      " FROM dandorak_payment_order_map m LEFT JOIN dandorak_quote_header q ON q.id=m.quote_id LEFT JOIN dandorak_order_header h ON h.id=q.order_header_id LEFT JOIN card_approval_details c ON c.id=m.card_id LEFT JOIN tax_invoice_sales t ON t.id=m.tax_id LEFT JOIN settle_remained s ON s.id=m.remain_id WHERE COALESCE(CONVERT_TZ(h.order_date,'+00:00','+09:00'),c.transaction_date,t.write_date,s.created_at)>=? AND COALESCE(CONVERT_TZ(h.order_date,'+00:00','+09:00'),c.transaction_date,t.write_date,s.created_at)<DATE_ADD(?,INTERVAL 1 DAY)";
    return this.repo.paged(
      'SELECT m.*' + sql + ' ORDER BY m.group_id DESC,m.id',
      'SELECT COUNT(*) AS total' + sql,
      [q.from, q.to],
      q.page,
      q.pageSize
    );
  }
  async lock(sql: SqlSession) {
    await sql.advisoryLock('tenapi:payment-mapping:v2');
  }
  async nextGroup(sql: SqlSession) {
    const rows = await this.repo.rows(
      'SELECT COALESCE(MAX(group_id),0)+1 AS id FROM dandorak_payment_order_map',
      [],
      sql
    );
    const value = String(rows[0]!.id);
    if (BigInt(value) > 2147483647n) throw new ConflictException();
    return value;
  }
  async status(source: Source, status: string, sql: SqlSession) {
    await this.repo.update(specs[source.type].table, 'id', source.id, { status }, sql);
  }
  async addMap(group: string, s: Source, sql: SqlSession) {
    return this.repo.insert(
      'dandorak_payment_order_map',
      { group_id: group, [specs[s.type].column]: s.id, amount: s.amount },
      sql
    );
  }
}
