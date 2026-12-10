import { createHash } from 'node:crypto';
import { RowDataPacket } from 'mysql2';
import { canonicalJson, CommandStore, CommandTransaction, JsonValue, OperationRecord } from '../dandorak/domain/idempotency';
import { MysqlDatabase, SqlSession } from './mysql';
const pendingHash = '0'.repeat(64);
const pendingResult = '{"$platformApiPendingV1":true}';
function storageKey(scope: string, key: string): string {
  // Separate new API keys from legacy caller-visible request IDs. Never expose this storage ID as identity.
  return 'p1' + createHash('sha256').update(canonicalJson([scope, key])).digest('hex').slice(0, 62);
}
export interface MysqlCommandTransaction extends CommandTransaction { readonly sql: SqlSession }
/** Opt-in adapter, not registered in the running app until auth/result-retention contracts are approved.
 * Uses the existing mutation table; no schema change. Reserves the PK before business writes,
 * holds its unique row lock through result save, and rolls back the reservation on failure.
 */
export class MysqlCommandStore implements CommandStore<MysqlCommandTransaction> {
  constructor(private readonly db: MysqlDatabase) {}
  transaction<T>(work: (tx: MysqlCommandTransaction) => Promise<T>): Promise<T> {
    return this.db.session(async sql => {
      const reservations = new Set<string>();
      const tx: MysqlCommandTransaction = {
        sql,
        getOperationForUpdate: async (scope, key) => {
          const id = storageKey(scope, key);
          await sql.query('INSERT INTO dandorak_kakao_order_mutations (request_id, payload_hash, result_json, created_at) ' +
            'VALUES (?, ?, ?, CURRENT_TIMESTAMP) ON DUPLICATE KEY UPDATE request_id = request_id', [id, pendingHash, pendingResult]);
          const rows = await sql.query<RowDataPacket[]>(
            'SELECT payload_hash, result_json FROM dandorak_kakao_order_mutations WHERE request_id = ? FOR UPDATE', [id]);
          const row = rows[0];
          if (!row) throw new Error('OPERATION_UNAVAILABLE');
          if (row.payload_hash === pendingHash && row.result_json === pendingResult) {
            reservations.add(id);
            return undefined;
          }
          const result: JsonValue = JSON.parse(String(row.result_json)) as JsonValue;
          canonicalJson(result);
          return { hash: String(row.payload_hash), result };
        },
        saveOperation: async (scope, key, record: OperationRecord) => {
          const id = storageKey(scope, key);
          if (!reservations.has(id)) throw new Error('OPERATION_NOT_RESERVED');
          await sql.query('UPDATE dandorak_kakao_order_mutations SET payload_hash = ?, result_json = ? WHERE request_id = ?',
            [record.hash, canonicalJson(record.result), id]);
          reservations.delete(id);
        }
      };
      const result = await work(tx);
      if (reservations.size) throw new Error('OPERATION_NOT_COMPLETED');
      return result;
    }, true);
  }
}
