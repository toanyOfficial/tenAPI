import { createHash, randomUUID } from 'node:crypto';
import { Problem, expect } from './input.js';
const owner = 'service_id=? AND tenant_id=? AND subject_id=? AND operation_key=?';
const leaseSeconds = 60;
const table = 'tenapi_operation_receipts';

function replay(row, digest) {
  expect(row?.request_hash === digest, 'KEY_CONFLICT', 409);
  if (row.status === 'PENDING') return { status: 202, data: { status: 'PENDING' } };
  const saved = typeof row.outcome === 'string' ? JSON.parse(row.outcome) : row.outcome;
  if (row.status === 'FAILED') throw new Problem(saved.status, saved.code);
  expect(row.status === 'COMMITTED' && saved, 'UNKNOWN_RESULT', 503);
  return saved;
}
function businessError(err) {
  if (err instanceof Problem) return err;
  if (err.code === 'ER_DUP_ENTRY') return new Problem(409, 'DUPLICATE');
  if (['ER_ROW_IS_REFERENCED_2', 'ER_NO_REFERENCED_ROW_2'].includes(err.code))
    return new Problem(409, 'REFERENCE_CONFLICT');
  if (['ER_WARN_DATA_OUT_OF_RANGE', 'ER_DATA_TOO_LONG'].includes(err.code))
    return new Problem(422, 'OUT_OF_RANGE');
}
// The first autocommit reserves the key. A lost response must never cause a second write.
export async function command(pool, actor, key, op, input, work, { serializable = false } = {}) {
  expect(pool, 'WRITES_DISABLED', 503);
  const ids = [actor.service, actor.tenant, actor.subject, key];
  const digest = createHash('sha256')
    .update(JSON.stringify([op, input]))
    .digest('hex');
  const claim = randomUUID();
  const c = await pool.getConnection();
  let reusable = false;
  // The parent tables are read-only. Serialize even when the child row does not exist.
  const lock = ['W118', 'W119', 'W120', 'W123'].includes(op)
    ? 'smartplace'
    : op === 'W066'
      ? 'push-registration'
      : op === 'W053'
        ? 'schedule:' + input.id + ':' + input.date
        : op === 'W047'
          ? 'recipe:' + input.dandorak_item_id
          : null;
  try {
    await c.query("SET SESSION time_zone='+09:00',innodb_lock_wait_timeout=3");
    if (lock) {
      const [[row]] = await c.execute("SELECT GET_LOCK(CONCAT('tenapi:',?),3) AS acquired", [lock]);
      expect(row.acquired === 1, 'BUSY', 429);
    }
    try {
      await c.execute(
        `INSERT INTO ${table}(service_id,tenant_id,subject_id,operation_key,status,request_hash,claim_id,lease_until)
 VALUES(?,?,?,?,'PENDING',?,?,UTC_TIMESTAMP()+INTERVAL ${leaseSeconds} SECOND)`,
        [...ids, digest, claim]
      );
    } catch (err) {
      if (err.code !== 'ER_DUP_ENTRY') throw err;
      const [[row]] = await c.execute(`SELECT request_hash,status,outcome FROM ${table} WHERE ${owner}`, ids);
      reusable = true;
      return replay(row, digest);
    }
    if (serializable) await c.query('SET TRANSACTION ISOLATION LEVEL SERIALIZABLE');
    await c.beginTransaction();
    // The first reservation fixes the batch day even when it waits across KST midnight.
    const window =
      op === 'W126'
        ? `,DATE_FORMAT(lease_until - INTERVAL ${leaseSeconds} SECOND + INTERVAL 9 HOUR,'%Y-%m-%d') batch_day`
        : '';
    const [[row]] = await c.execute(
      `SELECT claim_id,status,lease_until>UTC_TIMESTAMP() active_claim${window} FROM ${table} WHERE ${owner} FOR UPDATE`,
      ids
    );
    expect(row?.claim_id === claim && row.status === 'PENDING' && row.active_claim, 'UNKNOWN_RESULT', 503);
    await c.query('SAVEPOINT business');
    let result, failure;
    try {
      result = { status: 200, data: await work(c, row.batch_day) };
    } catch (e) {
      failure = businessError(e);
      if (!failure) throw e;
      await c.query('ROLLBACK TO SAVEPOINT business');
      result = { status: failure.status, code: failure.code };
    }
    const [saved] = await c.execute(
      `UPDATE ${table} SET status=?,outcome=?,lease_until=NULL WHERE ${owner} AND claim_id=? AND status='PENDING'`,
      [failure ? 'FAILED' : 'COMMITTED', JSON.stringify(result), ...ids, claim]
    );
    expect(saved.affectedRows === 1, 'UNKNOWN_RESULT', 503);
    await c.commit();
    reusable = true;
    if (failure) throw failure;
    return result;
  } finally {
    // Never recycle a connection with an uncertain transaction. Unresolved claims require reconciliation.
    if (reusable && lock) {
      try {
        const [[row]] = await c.execute("SELECT RELEASE_LOCK(CONCAT('tenapi:',?)) AS released", [lock]);
        reusable = row.released === 1;
      } catch {
        reusable = false;
      }
    }
    if (reusable) c.release();
    else c.destroy();
  }
}
