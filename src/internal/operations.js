import { createHmac, timingSafeEqual, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';

// W125 is deliberately read-only. Never return stored request/response bodies.
export const routes = [
  { id: 'W125', method: 'GET', path: /^\/v1\/operations\/([a-zA-Z0-9_-]{16,128})$/, scope: 'operation:read' }
];

const identifier = /^[A-Za-z0-9_-]{1,96}$/;
const validKey = (value) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);

function authenticate(services, seen, req, now) {
  const one = (name) => (req.headersDistinct[name]?.length === 1 ? req.headers[name] : '');
  const service = one('x-service');
  const client = services.get(service);
  const bearer = one('authorization').match(/^Bearer ([a-f0-9]{64})$/);
  if (!client || !bearer || !timingSafeEqual(Buffer.from(client.token), Buffer.from(bearer[1]))) return;
  const tenant = one('x-tenant');
  const subject = one('x-subject');
  const timestamp = one('x-timestamp');
  const nonce = one('x-nonce');
  const signature = one('x-signature');
  if (
    ![tenant, subject, nonce].every((id) => identifier.test(id)) ||
    !/^\d{13}$/.test(timestamp) ||
    Math.abs(now - Number(timestamp)) > 30000 ||
    !validKey(signature)
  )
    return;
  const message = ['tenapi-internal', service, tenant, subject, req.method, req.url, timestamp, nonce].join(
    '\n'
  );
  const expected = createHmac('sha256', Buffer.from(client.signingKey, 'hex')).update(message).digest();
  if (!timingSafeEqual(expected, Buffer.from(signature, 'hex'))) return;
  const key = service + ':' + nonce;
  for (const [k, expires] of seen) {
    if (expires >= now) break;
    seen.delete(k);
  }
  if (seen.has(key) || seen.size >= 10000) return;
  seen.set(key, now + 60000);
  return { service, tenant, subject, scopes: client.scopes };
}

export function createInternal(clients, lookup) {
  const services = new Map();
  const secrets = new Set();
  if (!Array.isArray(clients) || !clients.length) throw Error('Missing internal clients');
  for (const { service, token, signingKey, scopes } of clients) {
    if (
      typeof service !== 'string' ||
      !identifier.test(service) ||
      services.has(service) ||
      !Array.isArray(scopes) ||
      !scopes.every((s) => routes.some((r) => r.scope === s))
    ) {
      throw Error('Invalid internal client');
    }
    for (const value of [token, signingKey]) {
      if (!validKey(value) || secrets.has(value)) throw Error('Invalid internal secret');
      secrets.add(value);
    }
    services.set(service, { token, signingKey, scopes });
  }
  const seen = new Map();
  return createServer({ headersTimeout: 5000, requestTimeout: 8000 }, async (req, res) => {
    const requestId = randomUUID();
    function send(status, body) {
      res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store'
      });
      res.end(JSON.stringify(body));
    }
    const fail = (status, code) => send(status, { error: { code, message: code, requestId } });
    const route = routes.find((r) => req.method === r.method && r.path.test(req.url));
    if (!route) return fail(404, 'NOT_FOUND');
    if (req.headers['transfer-encoding'] || Number(req.headers['content-length'] || 0) !== 0) {
      return fail(400, 'INVALID_REQUEST');
    }
    const actor = authenticate(services, seen, req, Date.now());
    if (!actor) return fail(401, 'UNAUTHORIZED');
    if (!actor.scopes.includes(route.scope)) return fail(403, 'FORBIDDEN');
    try {
      const row = await lookup(actor, route.path.exec(req.url)[1]);
      if (!row) return fail(404, 'NOT_FOUND');
      if (!['PENDING', 'COMMITTED', 'FAILED'].includes(row.status)) return fail(500, 'INVALID_STATE');
      send(200, { data: { status: row.status } });
    } catch {
      fail(503, 'DB_UNAVAILABLE');
    }
  });
}

export function lookupOperation(pool) {
  return async ({ service, tenant, subject }, key) => {
    const [rows] = await pool.execute(
      'SELECT status FROM tenapi_operation_receipts WHERE service_id=? AND tenant_id=? AND subject_id=? AND operation_key=? LIMIT 1',
      [service, tenant, subject, key]
    );
    return rows[0];
  };
}
