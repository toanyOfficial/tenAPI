import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { request } from '../s2/client.js';
import { pushRoutes } from '../../src/internal/push/routes.js';
import { targets, repository, runScheduledPushJobs } from '../../src/internal/push/schedule.js';
import { digest } from '../../src/internal/push/worker.js';

export function pushAccounts(token) {
  const accounts = pushRoutes.map((r) => ({
    service: 'push' + r.id,
    tenant: 'tenant',
    token: token(),
    signingKey: token(),
    scopes: r.write ? [r.scope, 'operation:read'] : [r.scope]
  }));
  accounts[1].scopes.push('W063:write');
  accounts.splice(3, 1);
  return accounts;
}
export async function seedPush(db) {
  const schema = readFileSync(new URL('./schema.sql', import.meta.url), 'utf8');
  for (const sql of schema.split(/;\s*\n/)) if (sql.trim()) await db.query(sql);
  await db.query(
    "INSERT INTO push_templates(template_code,title_template,body_template) VALUES('fixture','title','body')"
  );
  for (const [code, target] of Object.entries(targets))
    await db.execute(
      "INSERT INTO push_rules(rule_code,template_id,target_type,trigger_type,trigger_key) VALUES(?,1,?,'EVENT',?)",
      [code, target, code]
    );
}
export async function exercisePush(url, clients, db, report, check, s2) {
  const covered = new Set();
  async function call(
    n,
    x = {},
    subject = 'worker',
    key = randomUUID(),
    id = 1,
    status = 200,
    client = clients.find((a) => a.scopes.some((s) => s.startsWith('W0' + n + ':')))
  ) {
    report.phase = 's3-W0' + n;
    const { url: path, init } = request(client, n, x, id, key, subject);
    const res = await fetch(url + path, init),
      json = await res.json();
    assert.equal(res.status, status, 'W0' + n + ' ' + (json.error?.code ?? 'response') + ' ' + res.status);
    if (status === 200) covered.add(n);
    return json.data;
  }
  const customer = '01000000000';
  const input = { deviceFingerprint: 'device', fcmToken: 'synthetic-token', userType: 'CUSTOMER' };
  const [before] = await db.query('SELECT * FROM order_payment_request');
  const diag = await call(60, { orderId: 1 });
  assert.equal(diag.config.length, 15);
  assert.equal(diag.offsetMinutes, 540);
  assert.equal(diag.jobs[0].body, 'body');
  await call(61, { limit: 1 }, 'worker', randomUUID(), 1, 403, s2[1]);
  await call(68, { deliveryDate: '2026-11-01', testMode: true }, 'worker', randomUUID(), 1, 403, clients[1]);
  assert.equal((await call(66, input, customer)).enabled, true);
  assert.equal(
    (await call(65, { deviceFingerprint: 'device', tokenHash: digest(input.fcmToken) }, customer))
      .tokenMatches,
    true
  );
  await call(66, { ...input, userType: 'ADMIN' }, customer, randomUUID(), 1, 403);
  const event = { event: 'ORDER_CREATED', referenceId: 1 };
  assert.equal((await call(64, event))[0].created, true);
  assert.equal((await call(64, event))[0].reason, 'DUPLICATE');
  const key = randomUUID();
  const [a, b] = await Promise.all(['a', 'b'].map((w) => call(61, { limit: 1 }, w, key)));
  const jobs = [...a.jobs, ...b.jobs];
  const job = jobs.find((j) => j.orderId === 1 && j.targets.length);
  assert.ok(job);
  assert.equal(new Set(jobs.map((j) => j.id)).size, jobs.length);
  const worker = a.jobs.includes(job) ? 'a' : 'b';
  assert.deepEqual(await call(61, { limit: 1 }, worker, key), { claimed: 1, replayed: true });
  const result = {
    attempt: job.attempt,
    results: job.targets.map(({ id, tokenHash }) => ({ id, tokenHash, status: 'EXPIRED', httpStatus: 404 }))
  };
  const resultKey = randomUUID();
  await call(63, { ...result, attempt: job.attempt + 1 }, worker, randomUUID(), job.id, 409);
  await call(63, result, 'other', randomUUID(), job.id, 409);
  await call(63, { ...result, results: [] }, worker, randomUUID(), job.id, 409);
  await call(66, { ...input, fcmToken: 'replacement' }, customer);
  for (let i = 0; i < 2; i++)
    assert.equal((await call(63, result, worker, resultKey, job.id)).status, 'DONE');
  await call(63, result, worker, randomUUID(), job.id, 409);
  assert.equal((await call(65, { deviceFingerprint: 'device' }, customer)).enabled, true);
  assert.equal((await db.query('SELECT COUNT(*) n FROM push_message_logs'))[0][0].n, 1);
  await db.query(
    "INSERT INTO push_jobs(target_type,title,body,scheduled_at,dedup_key) VALUES('ADMIN','fixture','fixture',NOW()-INTERVAL 1 DAY,'lost')"
  );
  const abandoned = await call(61, { limit: 5 });
  await db.query("UPDATE push_jobs SET locked_at=NOW()-INTERVAL 1 DAY WHERE status='LOCKED'");
  assert.ok((await call(62)).expired > 0);
  const lost = abandoned.jobs.find((j) => j.title === 'fixture');
  await call(63, { attempt: lost.attempt, results: [] }, 'worker', randomUUID(), lost.id, 409);
  assert.equal((await call(61, { limit: 5 })).claimed, 0);
  // Exercise all scheduled SQL even when the test runner starts outside business hours.
  await db.beginTransaction();
  try {
    const scheduled = await runScheduledPushJobs(await repository(db), new Date('2026-10-31T15:00:00+09:00'));
    assert.equal(scheduled.length, 5);
    assert.ok(scheduled[3].created > 0);
    assert.equal(
      (await runScheduledPushJobs(await repository(db), new Date('2026-10-31T15:00:00+09:00')))[3].created,
      0
    );
  } finally {
    await db.rollback();
  }
  await db.query("INSERT INTO dandorak_ledger(ledger_key,current_balance) VALUES ('fixture',1)");
  for (const x of [
    { event: 'QUOTE_UPDATED', referenceId: 1 },
    { event: 'LEDGER_UPDATED', referenceId: 1 },
    { event: 'ORDER_UPDATED', referenceId: 1, menuQuantityChanged: true },
    { event: 'ORDER_CANCELLED', referenceId: 2 }
  ]) {
    assert.equal((await call(64, x))[0].created, true);
  }
  await call(
    64,
    { event: 'PAYMENT_COMPLETED', referenceId: 1, completion: 'payment' },
    'worker',
    randomUUID(),
    1,
    409
  );
  assert.deepEqual(await call(64, { event: 'DRIVER_ASSIGNED', referenceId: 1, before: null }), []);
  const [tasks] = await Promise.all([call(67), check()]);
  assert.equal(tasks[0].task, 'PAYMENT_REQUEST_IMMINENT_ADMIN');
  assert.deepEqual((await db.query('SELECT * FROM order_payment_request'))[0], before);
  const sms = await call(68, { deliveryDate: '2026-11-01', testMode: false });
  assert.ok(sms.some((r) => r.header.id === 1 && r.details.length > 1));
  assert.ok(!sms.some((r) => r.header.id === 2));
  assert.deepEqual(await call(68, { deliveryDate: '2026-11-01', testMode: true }), sms.slice(0, 1));
  assert.ok(
    !JSON.stringify((await db.query('SELECT outcome FROM tenapi_operation_receipts'))[0]).includes(
      input.fcmToken
    )
  );
  assert.equal(covered.size, 9);
  report.s3 = { routes: covered.size, workers: 2, externalSends: 0 };
}
