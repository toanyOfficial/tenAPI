import assert from 'node:assert/strict';
import { test } from 'node:test';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createInternal } from '../../src/internal/operations.js';
import { reads } from '../../src/internal/routes.js';
import { inputs, signed } from '../../verification/contracts/dandorak_web/cases.js';

async function setup(t) {
  const account = {
    service: 'web',
    token: '1'.repeat(64),
    signingKey: '2'.repeat(64),
    tenant: 'tenant',
    scopes: reads.map((r) => r.scope)
  };
  const finance = {
    ...account,
    service: 'finance',
    token: '3'.repeat(64),
    signingKey: '4'.repeat(64),
    scopes: ['W022:read']
  };
  const calls = [];
  const server = createInternal([account, finance], null, async (route, a, input) => {
    calls.push(route.id);
    return input;
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((r) => server.close(r)));
  const send = async ({ url, init }, status) => {
    const res = await fetch('http://127.0.0.1:' + server.address().port + url, init);
    assert.equal(res.status, status, url);
    await res.json();
  };
  return { account, finance, calls, send };
}
test('every S1 contract matches the approved method and path, rejects both official tokens before DB', async (t) => {
  const { account, send, calls } = await setup(t);
  const spec = readFileSync('docs/dandorak_web-api-gap-analysis.md', 'utf8');
  const approved = [...spec.matchAll(/^\|(W\d+)\|S1 [^|]+\|`([^\x60]+)`/gm)].map((m) => [m[1], m[2]]);
  assert.equal(approved.length, 37);
  assert.deepEqual(
    reads.map((r) => [r.id, r.method + ' ' + r.template]),
    approved
  );
  for (const route of reads) {
    for (const key of ['a', 'b']) {
      const request = signed(account, route);
      request.init.headers.authorization = 'Bearer ' + key.repeat(64);
      await send(request, 401);
    }
    await send(signed(account, route), 200);
  }
  assert.deepEqual(
    calls,
    reads.map((r) => r.id)
  );
});
test('signature covers tenant, body and path; scope, validation and replay checks precede reads', async (t) => {
  const { account, finance, send, calls } = await setup(t);
  const route = (id) => reads.find((r) => r.id === id);
  await send(signed(finance, route('W023')), 403);
  await send(signed({ ...account, tenant: 'other' }, route('W023')), 403);
  await send(signed(account, { ...route('W023'), role: 'finance' }), 403);
  const post = signed(account, route('W012'));
  post.init.body = '{"mode":"latest"}';
  await send(post, 401);
  const get = signed(account, route('W014'));
  get.url += '&offset=10';
  await send(get, 401);
  for (const [n, input] of [
    [23, { ...inputs[23], axis: 'invalid' }],
    [23, { ...inputs[23], startDate: '2026-02-30' }],
    [31, { ...inputs[31], endMonth: '2025-12' }],
    [14, { phone: '01000000001' }],
    [12, { mode: 'latest', phone: '01000000001' }],
    [130, { ...inputs[130], items: [{ itemId: 1, quantity: -1 }] }]
  ]) {
    await send(signed(account, route('W' + String(n).padStart(3, '0')), input), 400);
  }
  assert.equal(calls.length, 0);
  const req = signed(account, route('W023'));
  await send(req, 200);
  await send(req, 401);
});

test('long reports share one slot and release it on connection failure', async () => {
  const { reader } = await import('../../src/internal/reads.js');
  const blocked = Promise.withResolvers();
  let count = 0;
  const read = reader({
    getConnection() {
      count++;
      return blocked.promise;
    }
  });
  const first = read({ id: 'W023' });
  await assert.rejects(read({ id: 'W031' }), { status: 429 });
  assert.equal(count, 1);
  blocked.reject(new Error('offline'));
  await assert.rejects(first, /offline/);
  await assert.rejects(read({ id: 'W024' }), /offline/);
  assert.equal(count, 2);
});
