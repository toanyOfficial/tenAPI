import { createHash } from 'node:crypto';
import { expect } from '../resources/input.js';

export const digest = (value) => createHash('sha256').update(value).digest('hex');
// Bind the exact target snapshot to the authenticated worker and attempt without storing tokens in receipts.
function owner(actor, id, attempt, targets) {
  return digest(
    JSON.stringify([
      actor.service,
      actor.tenant,
      actor.subject,
      id,
      attempt,
      targets.map((t) => [t.id, t.tokenHash])
    ])
  );
}
export async function claim(c, actor, limit) {
  const [jobs] = await c.query(
    "SELECT id,title,body,target_url targetUrl,payload_json payloadJson,reference_type referenceType,reference_id referenceId,order_id orderId,attempt_count+1 attempt FROM push_jobs WHERE status='READY' AND scheduled_at<=NOW() ORDER BY scheduled_at,id LIMIT ? FOR UPDATE SKIP LOCKED",
    [limit]
  );
  if (!jobs.length) return jobs;
  const [rows] = await c.query(
    `SELECT j.id jobId,s.id,s.fcm_token fcmToken FROM push_jobs j JOIN push_subscriptions s
 ON s.enabled_yn=1 AND ((j.target_type='ADMIN' AND s.admin_device_yn=1) OR (j.target_type<>'ADMIN' AND j.target_key=s.user_key))
 WHERE j.id IN (?) ORDER BY j.id,s.id`,
    [jobs.map((j) => j.id)]
  );
  const grouped = Map.groupBy(rows, (t) => t.jobId);
  for (const job of jobs) {
    job.targets = (grouped.get(job.id) ?? []).map(({ id, fcmToken }) => ({
      id,
      fcmToken,
      tokenHash: digest(fcmToken)
    }));
    expect(job.targets.length <= 128, 'TARGET_LIMIT', 422);
    await c.execute(
      "UPDATE push_jobs SET status='LOCKED',locked_at=NOW(),worker_id=?,attempt_count=attempt_count+1 WHERE id=?",
      [owner(actor, job.id, job.attempt, job.targets), job.id]
    );
  }
  return jobs;
}
export async function finish(c, actor, { id, attempt, results, cancelled }) {
  const [[row]] = await c.execute(
    `SELECT worker_id FROM push_jobs WHERE id=? AND status='LOCKED' AND attempt_count=?
 AND locked_at>=NOW()-INTERVAL 30 MINUTE FOR UPDATE`,
    [id, attempt]
  );
  expect(row?.worker_id === owner(actor, id, attempt, results), 'STALE_OR_INVALID_CLAIM', 409);
  const failed = results.filter((t) => t.status === 'FAILED').length;
  if (!cancelled && results.length) {
    await c.query(
      'INSERT INTO push_message_logs(push_job_id,subscription_id,status,http_status,fcm_error_code,sent_at) VALUES ?',
      [results.map((t) => [id, t.id, t.status, t.httpStatus ?? null, t.code ?? null, new Date()])]
    );
    for (const t of results)
      if (t.status === 'EXPIRED')
        await c.execute('UPDATE push_subscriptions SET enabled_yn=0 WHERE id=? AND SHA2(fcm_token,256)=?', [
          t.id,
          t.tokenHash
        ]);
  }
  const status = cancelled ? 'CANCELLED' : failed || !results.length ? 'FAILED' : 'DONE';
  const reason = cancelled
    ? '발송 직전 유효성 검사에서 취소됨'
    : failed
      ? failed + '개 디바이스 발송 실패'
      : results.length
        ? null
        : '활성 구독이 없음';
  await c.execute(
    "UPDATE push_jobs SET status=?,sent_at=IF(?='DONE',NOW(),sent_at),last_error=?,locked_at=NULL WHERE id=?",
    [status, status, reason, id]
  );
  return { status };
}
export async function expire(c) {
  const [r] = await c.query(
    "UPDATE push_jobs SET status='FAILED',last_error='Worker lock timeout',locked_at=NULL WHERE status='LOCKED' AND locked_at<NOW()-INTERVAL 30 MINUTE"
  );
  return { expired: r.affectedRows };
}
