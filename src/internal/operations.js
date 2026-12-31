import { legacyAudience } from './push/legacy.js';
import { marketingRoutes, checkMarketingScopes } from './marketing/routes.js';
import { financeRoutes, checkFinanceScopes, extras } from './finance/routes.js';
import { orderRoutes, checkOrderScopes, modifiers } from './orders/routes.js';
import { pushRoutes, checkScopes } from './push/routes.js';
import { resources } from './resources/routes.js';
import { Problem } from './resources/input.js';
import { reads } from './routes.js';
import { validate, InputError, requireValue } from './input.js';
import { createHash, createHmac, timingSafeEqual, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';

// W125 is deliberately read-only. Never return stored request/response bodies.
export const routes = [
  { id: 'W125', method: 'GET', path: /^\/v1\/operations\/([a-zA-Z0-9_-]{16,128})$/, scope: 'operation:read' }
];

const identifier = /^[A-Za-z0-9_-]{1,96}$/;
const validKey = (value) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);

function authenticate(services, seen, req, now, body, route) {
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
  const parts = ['tenapi-internal', service, tenant, subject, req.method, req.url, timestamp, nonce];
  if (route.role) parts.push(one('x-role'));
  if (route.write) parts.push(one('idempotency-key'));
  if (req.method === 'POST' || route.write) parts.push(createHash('sha256').update(body).digest('hex'));
  const message = parts.join('\n');
  const expected = createHmac('sha256', Buffer.from(client.signingKey, 'hex')).update(message).digest();
  if (!timingSafeEqual(expected, Buffer.from(signature, 'hex'))) return;
  const key = service + ':' + nonce;
  for (const [k, expires] of seen) {
    if (expires >= now) break;
    seen.delete(k);
  }
  if (seen.has(key) || seen.size >= 10000) return;
  seen.set(key, now + 60000);
  return { placeIds: client.placeIds, role: one('x-role'), service, tenant, subject, scopes: client.scopes };
}

export function createInternal(
  clients,
  lookup,
  read,
  handleResource,
  handlePush,
  handleOrders,
  handleFinance,
  handleMarketing,
  handleLegacy
) {
  const services = new Map();
  const secrets = new Set();
  if (!Array.isArray(clients) || !clients.length) throw Error('Missing internal clients');
  let boundTenant;
  for (const { service, token, signingKey, scopes, tenant, placeIds } of clients) {
    if (
      typeof service !== 'string' ||
      !identifier.test(service) ||
      services.has(service) ||
      !Array.isArray(scopes) ||
      !scopes.every(
        (s) =>
          [
            ...routes,
            ...reads,
            ...resources,
            ...pushRoutes,
            ...orderRoutes,
            ...financeRoutes,
            legacyAudience,
            ...marketingRoutes
          ].some((r) => r.scope === s) ||
          [
            ...extras,
            ...modifiers,
            'subscription:admin',
            'order:all',
            'regular:all',
            'regular:manager'
          ].includes(s)
      )
    ) {
      throw Error('Invalid internal client');
    }
    if (scopes.includes(legacyAudience.scope) && (!handleLegacy || scopes.length !== 1))
      throw Error('Dedicated legacy SMS credentials required');
    checkScopes(scopes);
    checkOrderScopes(scopes);
    checkFinanceScopes(scopes);
    checkMarketingScopes(scopes, placeIds);
    for (const value of [token, signingKey]) {
      if (!validKey(value) || secrets.has(value)) throw Error('Invalid internal secret');
      secrets.add(value);
    }
    if (
      scopes.some((s) => s.endsWith(':write')) &&
      (!scopes.includes('operation:read') ||
        scopes.some(
          (s) =>
            !s.endsWith(':write') &&
            s !== 'operation:read' &&
            s !== 'subscription:admin' &&
            !modifiers.includes(s) &&
            !extras.includes(s)
        ))
    )
      throw Error('Dedicated writer required');
    if (scopes.some((scope) => scope !== 'operation:read')) {
      if (typeof tenant !== 'string' || !identifier.test(tenant) || (boundTenant && tenant !== boundTenant))
        throw Error('Invalid tenant');
      boundTenant = tenant;
    }
    services.set(service, { token, signingKey, scopes, tenant, placeIds });
  }
  const seen = new Map();
  return createServer({ headersTimeout: 5000, requestTimeout: 8000 }, async (req, res) => {
    const requestId = randomUUID();
    function send(status, body) {
      const json = JSON.stringify(body);
      res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store'
      });
      res.end(json);
    }
    const fail = (status, code) => send(status, { error: { code, message: code, requestId } });
    const [path, search] = req.url.split('?');
    const route =
      routes.find((r) => req.method === r.method && r.path.test(req.url)) ||
      (handleLegacy &&
        req.method === legacyAudience.method &&
        legacyAudience.path.test(path) &&
        legacyAudience) ||
      (handleMarketing && marketingRoutes.find((r) => req.method === r.method && r.path.test(path))) ||
      (handleFinance && financeRoutes.find((r) => req.method === r.method && r.path.test(path))) ||
      (handleOrders && orderRoutes.find((r) => req.method === r.method && r.path.test(path))) ||
      (handlePush && pushRoutes.find((r) => req.method === r.method && r.path.test(path))) ||
      (handleResource && resources.find((r) => req.method === r.method && r.path.test(path))) ||
      (read && reads.find((r) => req.method === r.method && r.path.test(path)));
    if (!route) return fail(404, 'NOT_FOUND');
    const post = req.method === 'POST' || route.write;
    const length = Number(req.headers['content-length'] || 0);
    if (
      req.headers['transfer-encoding'] ||
      length >
        (post
          ? route.id === 'W119'
            ? 10485760
            : ['W102', 'W103', 'W123'].includes(route.id)
              ? 1048576
              : 32768
          : 0) ||
      req.url.split('?').length > 2 ||
      (post && search !== undefined)
    )
      return fail(400, 'INVALID_REQUEST');
    try {
      let body;
      if (post) {
        requireValue(req.headers['content-type']?.split(';')[0] === 'application/json');
        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        body = Buffer.concat(chunks);
      }
      const actor = authenticate(services, seen, req, Date.now(), body, route);
      if (!actor) return fail(401, 'UNAUTHORIZED');
      if (!actor.scopes.includes(route.scope)) return fail(403, 'FORBIDDEN');
      if (route.id !== 'W125') {
        requireValue(actor.role === route.role && actor.tenant === services.get(actor.service).tenant, 403);
        const params = new URLSearchParams(search);
        requireValue(new Set(params.keys()).size === params.size);
        let raw = Object.fromEntries(params);
        if (post) {
          try {
            raw = JSON.parse(new TextDecoder('utf8', { fatal: true }).decode(body));
          } catch {
            throw new InputError();
          }
        }
        if (
          route === legacyAudience ||
          marketingRoutes.includes(route) ||
          financeRoutes.includes(route) ||
          orderRoutes.includes(route) ||
          resources.includes(route) ||
          pushRoutes.includes(route)
        ) {
          const handler =
            route === legacyAudience
              ? handleLegacy
              : marketingRoutes.includes(route)
                ? handleMarketing
                : financeRoutes.includes(route)
                  ? handleFinance
                  : orderRoutes.includes(route)
                    ? handleOrders
                    : pushRoutes.includes(route)
                      ? handlePush
                      : handleResource;
          const key = req.headers['idempotency-key'];
          const result = await handler(route, actor, path, raw, key);
          if (result.status === 202) res.setHeader('Location', '/v1/operations/' + key);
          return send(result.status, { data: result.data });
        }
        const input = validate(route, actor, route.path.exec(path)[1], raw);
        const data = await read(route, actor, input);
        if (data == null && ['W015', 'W017', 'W033', 'W034'].includes(route.id))
          return fail(404, 'NOT_FOUND');
        return send(200, { data });
      }
      const row = await lookup(actor, route.path.exec(req.url)[1]);
      if (!row) return fail(404, 'NOT_FOUND');
      if (!['PENDING', 'COMMITTED', 'FAILED'].includes(row.status)) return fail(500, 'INVALID_STATE');
      send(200, { data: { status: row.status } });
    } catch (error) {
      if (error instanceof Problem)
        return send(error.status, {
          error: { code: error.code, message: error.code, requestId, details: error.details }
        });
      if (error instanceof InputError)
        return fail(
          error.status,
          { 400: 'INVALID_REQUEST', 403: 'FORBIDDEN', 404: 'NOT_FOUND', 429: 'BUSY' }[error.status]
        );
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
