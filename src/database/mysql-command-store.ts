import { createHash } from 'node:crypto';
import { DomainError } from '../dandorak/domain/errors';
import { RowDataPacket } from 'mysql2';
import {
  canonicalJson,
  CommandStore,
  CommandTransaction,
  JsonValue,
  OperationRecord,
} from '../dandorak/domain/idempotency';
import { MysqlDatabase, SqlSession } from './mysql';
const pendingHash = '0'.repeat(64),
  pendingResult = '{"$platformApiPendingV2":true}';
const digest = (value: string) => createHash('sha256').update(value).digest('hex');
export function operationStorageKey(scope: string, key: string): string {
  return 'p2' + digest(canonicalJson([scope, key])).slice(0, 62);
}
export function operationOwner(clientId: string, actorId: string): string {
  return digest(canonicalJson([clientId, actorId]));
}
function context(scope: string) {
  const [clientId, actorId, action] = JSON.parse(scope) as [string, string, string, string];
  return { owner: operationOwner(clientId, actorId), action, scopeHash: digest(scope) };
}
export interface MysqlCommandTransaction extends CommandTransaction {
  readonly sql: SqlSession;
}
export interface StoredOperation {
  state: string;
  action: string;
  committed: boolean;
  result?: JsonValue;
  orderId?: string;
}
interface ResultRecord {
  $tenApi: 2;
  owner: string;
  scopeHash: string;
  action: string;
  orderId?: string;
  result: JsonValue;
}
export class MysqlCommandStore implements CommandStore<MysqlCommandTransaction> {
  constructor(private readonly db: MysqlDatabase) {}
  private async ensure(scope: string, key: string, hash: string) {
    const id = operationStorageKey(scope, key),
      ctx = context(scope);
    await this.db.session(async (s) => {
      await s.query(
        "INSERT INTO dandorak_kakao_quote_requests (request_id,payload_hash,original_title,approved_by,state,is_provisional,created_at) VALUES (?,?,?,?,'EXECUTING',1,CURRENT_TIMESTAMP) ON DUPLICATE KEY UPDATE request_id=request_id",
        [id, hash, ctx.action, ctx.owner]
      );
      const rows = await s.query<RowDataPacket[]>(
        'SELECT * FROM dandorak_kakao_quote_requests WHERE request_id=? FOR UPDATE',
        [id]
      );
      const row = rows[0];
      if (!row || row.approved_by !== ctx.owner) throw new DomainError('CONFLICT', 409);
      if (row.state === 'ABORTED') throw new DomainError('CONFLICT', 409);
      if (row.payload_hash !== hash) throw new DomainError('CONFLICT', 409);
      if (row.state === 'FAILED')
        await s.query(
          "UPDATE dandorak_kakao_quote_requests SET state='EXECUTING' WHERE request_id=?",
          [id]
        );
    }, true);
  }
  transaction<T>(work: (tx: MysqlCommandTransaction) => Promise<T>): Promise<T> {
    const owned = new Set<string>();
    const run = this.db.session(async (sql) => {
      const reservations = new Set<string>();
      const tx: MysqlCommandTransaction = {
        sql,
        getOperationForUpdate: async (scope, key, hash = pendingHash) => {
          const id = operationStorageKey(scope, key),
            ctx = context(scope);
          await this.ensure(scope, key, hash);
          owned.add(id);
          await sql.query(
            'INSERT INTO dandorak_kakao_order_mutations (request_id,payload_hash,result_json,created_at) VALUES (?,?,?,CURRENT_TIMESTAMP) ON DUPLICATE KEY UPDATE request_id=request_id',
            [id, pendingHash, pendingResult]
          );
          const rows = await sql.query<RowDataPacket[]>(
            'SELECT payload_hash,result_json FROM dandorak_kakao_order_mutations WHERE request_id=? FOR UPDATE',
            [id]
          );
          const row = rows[0];
          if (!row) throw new Error('OPERATION_UNAVAILABLE');
          if (row.payload_hash === pendingHash && row.result_json === pendingResult) {
            reservations.add(id);
            return undefined;
          }
          const record = JSON.parse(String(row.result_json)) as ResultRecord;
          if (
            record.$tenApi !== 2 ||
            record.owner !== ctx.owner ||
            record.scopeHash !== ctx.scopeHash
          )
            throw new DomainError('CONFLICT', 409);
          canonicalJson(record.result);
          return { hash: String(row.payload_hash), result: record.result };
        },
        saveOperation: async (scope, key, record: OperationRecord) => {
          const id = operationStorageKey(scope, key),
            ctx = context(scope);
          if (!reservations.has(id)) throw new Error('OPERATION_NOT_RESERVED');
          // This lock arbitrates a concurrent abort. ABORTED never becomes COMMITTED.
          const controls = await sql.query<RowDataPacket[]>(
            'SELECT state,approved_by FROM dandorak_kakao_quote_requests WHERE request_id=? FOR UPDATE',
            [id]
          );
          if (controls[0]?.state === 'ABORTED' || controls[0]?.approved_by !== ctx.owner)
            throw new DomainError('CONFLICT', 409);
          const result = record.result as Record<string, JsonValue>;
          const notification = result?.notification as Record<string, JsonValue> | undefined;
          const resource = (JSON.parse(scope) as string[])[3] ?? '';
          const orderId =
            /^orders\/(\d+)$/.exec(resource)?.[1] ??
            (notification?.orderId ? String(notification.orderId) : undefined);
          const stored: ResultRecord = {
            $tenApi: 2,
            owner: ctx.owner,
            scopeHash: ctx.scopeHash,
            action: ctx.action,
            ...(orderId ? { orderId } : {}),
            result: record.result,
          };
          await sql.query(
            'UPDATE dandorak_kakao_order_mutations SET payload_hash=?,result_json=? WHERE request_id=?',
            [record.hash, canonicalJson(stored as unknown as JsonValue), id]
          );
          await sql.query(
            "UPDATE dandorak_kakao_quote_requests SET state='COMMITTED',is_provisional=0 WHERE request_id=?",
            [id]
          );
          reservations.delete(id);
        },
      };
      const result = await work(tx);
      if (reservations.size) throw new Error('OPERATION_NOT_COMPLETED');
      return result;
    }, true);
    return run.catch(async (error) => {
      for (const id of owned) {
        try {
          await this.db.session((s) =>
            s.query(
              "UPDATE dandorak_kakao_quote_requests SET state='FAILED' WHERE request_id=? AND state='EXECUTING'",
              [id]
            )
          );
        } catch {}
      }
      throw error;
    });
  }
  async lookup(requestId: string, owner: string): Promise<StoredOperation | undefined> {
    return this.db.session(async (sql) => {
      const controls = await sql.query<RowDataPacket[]>(
        'SELECT state,original_title,approved_by FROM dandorak_kakao_quote_requests WHERE request_id=?',
        [requestId]
      );
      const control = controls[0];
      if (!control || control.approved_by !== owner) return undefined;
      if (control.state !== 'COMMITTED')
        return {
          state: String(control.state),
          action: String(control.original_title),
          committed: false,
        };
      const rows = await sql.query<RowDataPacket[]>(
        'SELECT result_json FROM dandorak_kakao_order_mutations WHERE request_id=?',
        [requestId]
      );
      const record = JSON.parse(String(rows[0]?.result_json)) as ResultRecord;
      if (record.$tenApi !== 2 || record.owner !== owner) throw new Error('OPERATION_UNAVAILABLE');
      return {
        state: 'COMMITTED',
        action: record.action,
        committed: true,
        result: record.result,
        ...(record.orderId ? { orderId: record.orderId } : {}),
      };
    });
  }
  async abort(scope: string, key: string): Promise<void> {
    const id = operationStorageKey(scope, key),
      ctx = context(scope);
    await this.db.session(async (sql) => {
      await sql.query(
        "INSERT INTO dandorak_kakao_quote_requests (request_id,payload_hash,original_title,approved_by,state,is_provisional,created_at) VALUES (?,?,?,?,'ABORTED',1,CURRENT_TIMESTAMP) ON DUPLICATE KEY UPDATE request_id=request_id",
        [id, pendingHash, ctx.action, ctx.owner]
      );
      const rows = await sql.query<RowDataPacket[]>(
        'SELECT state,approved_by FROM dandorak_kakao_quote_requests WHERE request_id=? FOR UPDATE',
        [id]
      );
      if (rows[0]?.approved_by !== ctx.owner || rows[0]?.state === 'COMMITTED')
        throw new DomainError('CONFLICT', 409);
      await sql.query(
        "UPDATE dandorak_kakao_quote_requests SET state='ABORTED' WHERE request_id=?",
        [id]
      );
    }, true);
  }
}
