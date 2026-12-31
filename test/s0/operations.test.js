import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createHmac, randomUUID } from 'node:crypto';
import { createInternal, lookupOperation, routes } from '../../src/internal/operations.js';

const client = {
  service: 'web',
  token: 'a'.repeat(64),
  signingKey: 'b'.repeat(64),
  scopes: ['operation:read']
};
const path = '/v1/operations/' + randomUUID();
function headers(overrides = {}, url = path) {
  const fields = {
    'x-service': 'web',
    'x-tenant': 'tenant',
    'x-subject': 'user',
    'x-nonce': randomUUID(),
    'x-timestamp': String(Date.now()),
    authorization: 'Bearer ' + client.token,
    ...overrides
  };
  const message = [
    'tenapi-internal',
    fields['x-service'],
    fields['x-tenant'],
    fields['x-subject'],
    'GET',
    url,
    fields['x-timestamp'],
    fields['x-nonce']
  ].join('\n');
  return {
    ...fields,
    'x-signature': createHmac('sha256', Buffer.from(client.signingKey, 'hex')).update(message).digest('hex')
  };
}
async function listen(t, lookup, config = client) {
  const server = createInternal([config], lookup);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return (fields, url = path) =>
    fetch('http://127.0.0.1:' + server.address().port + url, { headers: fields });
}

test('W125 only discloses state for the signed owner and operation', async (t) => {
  const lookup = lookupOperation({
    execute: async (sql, args) => {
      assert.match(sql, /service_id=\? AND tenant_id=\? AND subject_id=\? AND operation_key=\?/);
      return [
        args.join('/') === 'web/tenant/user/' + path.split('/').at(-1)
          ? [{ status: 'COMMITTED', payload: 'private' }]
          : []
      ];
    }
  });
  const call = await listen(t, lookup);
  const fields = headers();
  const res = await call(fields);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { data: { status: 'COMMITTED' } });
  assert.equal((await call(fields)).status, 401);
  for (const name of ['x-subject', 'x-tenant']) {
    assert.equal((await call(headers({ [name]: 'other' }))).status, 404);
  }
});

test('registered endpoints reject menu, health, tampering, stale signatures before SQL', async (t) => {
  let calls = 0;
  const call = await listen(t, async () => {
    calls++;
  });
  const examples = { W125: path };
  assert.deepEqual(
    routes.map((r) => r.id),
    Object.keys(examples)
  );
  for (const route of routes) {
    const url = examples[route.id];
    const valid = headers({}, url);
    assert.equal((await call(valid, url)).status, 404);
    assert.equal(calls, 1);
    for (const h of [
      {},
      ...['menu', 'health', 'c'.repeat(64)].map((token) =>
        headers({ authorization: 'Bearer ' + token }, url)
      ),
      { ...headers({}, url), 'x-subject': 'somebody' },
      headers({ 'x-timestamp': '1234567890123' }, url),
      headers({}, url + 'x')
    ]) {
      assert.equal((await call(h, url)).status, 401);
    }
    assert.equal(calls, 1);
  }
  for (const url of ['/health/db', '/v1/menu/query', path + '?extra=1'])
    assert.equal((await call(headers(), url)).status, 404);
});

test('denied scope, unavailable storage and invalid configuration fail closed', async (t) => {
  const offline = async () => {
    throw Error('private');
  };
  const denied = await listen(t, offline, { ...client, scopes: [] });
  assert.equal((await denied(headers())).status, 403);
  const request = await listen(t, offline);
  const res = await request(headers());
  assert.equal(res.status, 503);
  assert.doesNotMatch(await res.text(), /private/);
  assert.throws(() => createInternal([{ ...client, signingKey: client.token }], offline));
  assert.throws(() => createInternal([client, client], offline));
  assert.throws(() => createInternal([], offline));
});
