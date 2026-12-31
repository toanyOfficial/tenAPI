import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createApi } from '../src/api.js';
import { createConsole } from '../src/console.js';

async function listen(t, server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  return server.address().port;
}

const headers = { 'X-TenAPI-Console': '1', 'Content-Type': 'application/json' };

test('console serves local assets and calls the official API with server-owned image IDs', async t => {
  const calls = [];
  const api = createApi({ getConnection: () => ({
    ping() {}, release() {}, execute(sql, args) { calls.push(args); return [[]]; }
  }) });
  const apiPort = await listen(t, api);
  const root = 'http://127.0.0.1:' + await listen(t, createConsole(apiPort, [101]));
  assert.equal((await fetch('http://127.0.0.1:' + apiPort + '/console')).status, 404);
  for (const path of ['/console', '/console/style.css', '/console/app.js']) {
    const res = await fetch(root + path);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  }
  assert.deepEqual(await (await fetch(root + '/console/config', { headers })).json(), { apiPort, imageIds: [101] });
  assert.deepEqual(await (await fetch(root + '/health/db', { headers })).json(), { ok: true });
  const menu = body => fetch(root + '/v1/menu/query', { method: 'POST', headers, body: JSON.stringify(body) });
  assert.equal((await menu({ imageIds: [999] })).status, 400);
  assert.equal((await menu({ categories: [10] })).status, 400);
  assert.equal(calls.length, 0);
  const response = await menu({ categories: [7], sort: 'price_asc' });
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).filters.categories, [7]);
  assert.equal(calls[0][0], '[101]');
});

test('console rejects forwarded, cross-origin and unregistered requests', async t => {
  const apiPort = await listen(t, createApi({ getConnection() { throw Error('offline'); } }));
  const root = 'http://127.0.0.1:' + await listen(t, createConsole(apiPort));
  for (const extra of [{ 'X-Forwarded-For': '127.0.0.1' }, { Origin: 'https://example.org' }]) {
    assert.equal((await fetch(root + '/health/db', { headers: { ...headers, ...extra } })).status, 403);
  }
  assert.equal((await fetch(root + '/health/db')).status, 403);
  assert.equal((await fetch(root + '/v1/operations/example', { headers })).status, 404);
  assert.equal((await fetch(root + '/health/db', { headers })).status, 503);
});
