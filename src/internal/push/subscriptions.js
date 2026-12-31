import { expect } from '../resources/input.js';
import { digest } from './worker.js';
export async function state(c, actor, { deviceFingerprint, tokenHash }) {
  const [[row]] = await c.execute(
    'SELECT user_key,last_user_type,admin_device_yn,enabled_yn,SHA2(fcm_token,256) tokenHash FROM push_subscriptions WHERE BINARY device_fingerprint=? ORDER BY enabled_yn DESC,last_seen_at DESC,id DESC LIMIT 1',
    [deviceFingerprint]
  );
  const admin = actor.scopes.includes('subscription:admin');
  const matches = !!row && (admin || row.user_key === actor.subject);
  return {
    exists: !!row,
    enabled: !!row?.enabled_yn,
    tokenMatches: !!row && row.tokenHash === tokenHash,
    userKeyMatches: matches,
    adminDevice: matches && !!row.admin_device_yn,
    lastUserType: matches ? row.last_user_type : null
  };
}
export async function register(c, actor, input) {
  const {
    deviceFingerprint: device,
    fcmToken: token,
    browser,
    platform,
    userAgent,
    locale,
    userType
  } = input;
  const admin = actor.scopes.includes('subscription:admin');
  const [rows] = await c.execute(
    `SELECT id,enabled_yn,user_key,admin_device_yn,admin_registered_at,device_fingerprint,fcm_token FROM push_subscriptions
 WHERE BINARY device_fingerprint=? OR BINARY fcm_token=? ORDER BY (device_fingerprint=?) DESC,(BINARY fcm_token=?) DESC,enabled_yn DESC,id DESC FOR UPDATE`,
    [device, token, device, token]
  );
  const devices = rows.filter((r) => r.device_fingerprint === device);
  const match = rows.find((r) => r.fcm_token === token);
  const selected = match ?? devices[0];
  const wasAdmin = devices.some((r) => r.admin_device_yn);
  // A customer credential cannot redirect a privileged device to a fresh token.
  expect(
    admin ||
      (!wasAdmin && !match?.admin_device_yn) ||
      devices.some((r) => r.enabled_yn && r.fcm_token === token),
    'ADMIN_PROOF_REQUIRED',
    403
  );
  const key = admin ? (devices[0]?.user_key ?? match?.user_key ?? null) : actor.subject;
  const values = [
    key,
    userType,
    Number(admin || wasAdmin),
    Number(admin || wasAdmin),
    devices.find((r) => r.admin_registered_at)?.admin_registered_at ?? null,
    device,
    token,
    browser ?? null,
    platform ?? null,
    userAgent ?? null,
    locale ?? null
  ];
  const fields =
    'user_key=?,last_user_type=?,admin_device_yn=?,admin_registered_at=IF(?,COALESCE(admin_registered_at,?,NOW()),admin_registered_at),device_fingerprint=?,fcm_token=?,browser=?,platform=?,user_agent=?,locale=?,enabled_yn=1,last_seen_at=NOW()';
  if (selected) {
    await c.execute('UPDATE push_subscriptions SET ' + fields + ' WHERE id=?', [...values, selected.id]);
    await c.execute(
      'UPDATE push_subscriptions SET enabled_yn=0,last_seen_at=NOW() WHERE (BINARY device_fingerprint=? OR BINARY fcm_token=?) AND id<>? AND enabled_yn=1',
      [device, token, selected.id]
    );
  } else await c.execute('INSERT INTO push_subscriptions SET ' + fields, values);
  return state(c, actor, { deviceFingerprint: device, tokenHash: digest(token) });
}
