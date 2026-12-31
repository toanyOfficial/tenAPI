import { requireValue as check } from '../input.js';
import { expect } from '../resources/input.js';
import { command } from '../resources/commands.js';
import { claim, finish, expire } from './worker.js';
import { state, register } from './subscriptions.js';
import { repository, runScheduledPushJobs } from './schedule.js';
import { diagnostics, events } from './events.js';
import { selectOrders } from './audiences.js';

const fields = {
  W060: 'orderId',
  W061: 'limit',
  W062: '',
  W063: 'attempt results cancelled',
  W064: 'event referenceId',
  W065: 'deviceFingerprint tokenHash',
  W066: 'deviceFingerprint fcmToken userType browser platform locale userAgent',
  W067: '',
  W068: 'deliveryDate testMode'
};
const positive = (n) => Number.isSafeInteger(n) && n > 0;
const string = (s, n) => typeof s === 'string' && s.length <= n && !!s.trim();
const hash = (s) => string(s, 64) && /^[a-f0-9]{64}$/.test(s);
function exact(obj, list) {
  check(
    obj &&
      typeof obj === 'object' &&
      !Array.isArray(obj) &&
      Object.keys(obj).every((k) => k && list.split(' ').includes(k))
  );
}
export function validate(id, x, actor) {
  let allowed = fields[id];
  if (id === 'W064') {
    const extra = {
      ORDER_UPDATED: ' menuQuantityChanged',
      DRIVER_ASSIGNED: ' before',
      PAYMENT_COMPLETED: ' completion',
      ORDER_CREATED: '',
      ORDER_CANCELLED: '',
      QUOTE_UPDATED: '',
      LEDGER_UPDATED: ''
    };
    check(typeof x?.event === 'string' && Object.hasOwn(extra, x.event));
    allowed += extra[x.event];
  }
  exact(x, allowed);
  switch (id) {
    case 'W060':
      check(x.orderId === undefined || positive(x.orderId));
      break;
    case 'W061':
      check(positive(x.limit) && x.limit <= 25);
      break;
    case 'W063':
      check(
        positive(x.attempt) &&
          Array.isArray(x.results) &&
          x.results.length <= 128 &&
          [true, false, undefined].includes(x.cancelled)
      );
      for (const t of x.results) {
        exact(t, x.cancelled ? 'id tokenHash' : 'id tokenHash status httpStatus code');
        check(positive(t.id) && hash(t.tokenHash));
        if (!x.cancelled) {
          check(['SENT', 'FAILED', 'EXPIRED'].includes(t.status));
          check(
            t.httpStatus == null || (positive(t.httpStatus) && t.httpStatus >= 100 && t.httpStatus <= 599)
          );
          check(t.code == null || (string(t.code, 40) && /^[A-Z0-9_]+$/.test(t.code)));
        }
      }
      break;
    case 'W064':
      check(positive(x.referenceId));
      if (x.event === 'ORDER_UPDATED') check(typeof x.menuQuantityChanged === 'boolean');
      if (x.event === 'DRIVER_ASSIGNED') check(x.before === null || x.before === 0 || positive(x.before));
      if (x.event === 'PAYMENT_COMPLETED') check(['tax', 'payment'].includes(x.completion));
      break;
    case 'W065':
    case 'W066': {
      check(string(x.deviceFingerprint, 255) && /^[a-zA-Z0-9_.:-]+$/.test(x.deviceFingerprint));
      const admin = actor.scopes.includes('subscription:admin');
      check(admin || /^\d{1,32}$/.test(actor.subject), 403);
      if (id === 'W065') {
        check(x.tokenHash === undefined || hash(x.tokenHash));
        break;
      }
      check((admin ? ['ADMIN', 'SUPER_ADMIN'] : ['CUSTOMER', 'REGULAR_CUSTOMER']).includes(x.userType), 403);
      check(string(x.fcmToken, 4096) && !/[\s\x00]/.test(x.fcmToken));
      for (const [k, n] of Object.entries({ browser: 100, platform: 100, locale: 20, userAgent: 2048 }))
        check(x[k] == null || string(x[k], n));
      break;
    }
    case 'W068':
      check(
        string(x.deliveryDate, 10) &&
          /^\d{4}-\d\d-\d\d$/.test(x.deliveryDate) &&
          Number.isFinite(Date.parse(x.deliveryDate)) &&
          new Date(x.deliveryDate).toISOString().startsWith(x.deliveryDate) &&
          typeof x.testMode === 'boolean'
      );
  }
}
async function clock(c) {
  const [[r]] = await c.query(
    'SELECT UNIX_TIMESTAMP() stamp,TIMESTAMPDIFF(MINUTE,UTC_TIMESTAMP(),NOW()) minutes'
  );
  expect(r.minutes === 540, 'TIMEZONE_ERROR', 503);
  return new Date(r.stamp * 1000);
}
async function read(pool, id, actor, x) {
  const c = await pool.getConnection();
  try {
    await c.query("SET SESSION time_zone='+09:00'");
    await c.query('START TRANSACTION READ ONLY');
    const now = await clock(c);
    const data =
      id === 'W060'
        ? await diagnostics(c, await repository(c), now, x.orderId)
        : id === 'W065'
          ? await state(c, actor, x)
          : await selectOrders(c, x.deliveryDate, x.testMode);
    await c.commit();
    c.release();
    return { status: 200, data };
  } catch (e) {
    c.destroy();
    throw e;
  }
}
export function pushHandler(pool) {
  return async (route, actor, path, x, key) => {
    const { id } = route;
    validate(id, x, actor);
    if (!route.write) return read(pool, id, actor, x);
    check(string(key, 128) && /^[a-zA-Z0-9_-]{16,128}$/.test(key));
    if (id === 'W063') {
      x.id = Number(route.path.exec(path)[1]);
      check(positive(x.id));
    }
    let jobs;
    const result = await command(pool, actor, key, id, x, async (c) => {
      const now = await clock(c);
      switch (id) {
        case 'W061':
          jobs = await claim(c, actor, x.limit);
          return { claimed: jobs.length, replayed: true };
        case 'W062':
          return expire(c);
        case 'W063':
          return finish(c, actor, x);
        case 'W064':
          return events(c, await repository(c), now, x, key);
        case 'W066':
          return register(c, actor, x);
        case 'W067':
          return runScheduledPushJobs(await repository(c), now);
      }
    });
    // Only the first successful commit releases delivery material. Replays are receipts.
    if (jobs) result.data = { claimed: jobs.length, replayed: false, jobs };
    return result;
  };
}
