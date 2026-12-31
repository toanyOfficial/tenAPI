import { legacyAudience } from '../../src/internal/push/legacy.js';
import { marketingRoutes } from '../../src/internal/marketing/routes.js';
import { financeRoutes } from '../../src/internal/finance/routes.js';
import { orderRoutes } from '../../src/internal/orders/routes.js';
import { randomUUID, createHmac, createHash } from 'node:crypto';
import { pushRoutes } from '../../src/internal/push/routes.js';
import { resources } from '../../src/internal/resources/routes.js';
export function request(account, n, raw = {}, id = 1, key = randomUUID(), subject = 'owner') {
  const route = [
    legacyAudience,
    ...resources,
    ...pushRoutes,
    ...orderRoutes,
    ...financeRoutes,
    ...marketingRoutes
  ].find((r) => r.id === 'W' + String(n).padStart(3, '0'));
  const path = route.template.replace('{date}', '2026-11-01').replace('{id}', id);
  const hasBody = route.write || route.method === 'POST';
  const query = new URLSearchParams(raw);
  const url = path + (!hasBody && query.size ? '?' + query : '');
  const body = hasBody ? JSON.stringify(raw) : undefined;
  const stamp = String(Date.now()),
    nonce = randomUUID();
  const fields = [
    'tenapi-internal',
    account.service,
    account.tenant,
    subject,
    route.method,
    url,
    stamp,
    nonce,
    route.role
  ];
  if (route.write) fields.push(key);
  if (hasBody) fields.push(createHash('sha256').update(body).digest('hex'));
  const signature = createHmac('sha256', Buffer.from(account.signingKey, 'hex'))
    .update(fields.join('\n'))
    .digest('hex');
  return {
    url,
    init: {
      method: route.method,
      body,
      headers: {
        authorization: 'Bearer ' + account.token,
        'x-service': account.service,
        'x-tenant': account.tenant,
        'x-subject': subject,
        'x-role': route.role,
        'x-timestamp': stamp,
        'x-nonce': nonce,
        'x-signature': signature,
        ...(hasBody ? { 'content-type': 'application/json' } : {}),
        ...(route.write ? { 'idempotency-key': key } : {})
      },
      signal: AbortSignal.timeout(8000)
    }
  };
}
export function accounts(token) {
  return [false, true].map((write) => ({
    service: write ? 'writer' : 'reader',
    tenant: 'tenant',
    token: token(),
    signingKey: token(),
    scopes: [
      ...resources.filter((r) => r.write === write).map((r) => r.scope),
      ...(write ? ['operation:read'] : [])
    ]
  }));
}
