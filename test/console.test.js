import { request } from 'node:http';
import { hashPassword } from '../src/console-auth.js';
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
  assert.deepEqual(await (await fetch(root + '/console/config', { headers })).json(), { apiPort, imageIds: [101], authenticated: false });
  assert.deepEqual(await (await fetch(root + '/console/api/health/db', { headers })).json(), { ok: true });
  const menu = body => fetch(root + '/console/api/v1/menu/query', { method: 'POST', headers, body: JSON.stringify(body) });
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
    assert.equal((await fetch(root + '/console/api/health/db', { headers: { ...headers, ...extra } })).status, 403);
  }
  assert.equal((await fetch(root + '/console/api/health/db')).status, 403);
  assert.equal((await fetch(root + '/v1/operations/example', { headers })).status, 404);
  assert.equal((await fetch(root + '/console/api/health/db', { headers })).status, 503);
});

const origin = 'https://console.example.com';
const admin = 'operator';
const password = 'test-only-credential';

function proxy(port) {
  return (path, { method = 'GET', extra, body } = {}) => new Promise((resolve, reject) => {
    const req = request({
      host: '127.0.0.1', port, path, method,
      headers: { Host: 'console.example.com', 'X-Forwarded-Proto': 'https',
        'X-Forwarded-For': '192.0.2.1', Origin: origin, ...headers, ...extra }
    }, res => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { data += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, data }));
    });
    req.on('error', reject);
    req.end(body);
  });
}

function login(value) {
  return {
    method: 'POST', extra: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ admin, password: value }).toString()
  };
}

test('HTTPS mode requires explicit configuration and checks proxy, session and origin', async t => {
  const auth = { origin, admin, passwordHash: await hashPassword(password) };
  for (const bad of [{ origin: 'http://console.example.com' }, { origin: origin + '/console' },
    { admin: '' }, { passwordHash: password }]) {
    assert.throws(() => createConsole(3000, [], { ...auth, ...bad }));
  }
  let calls = 0;
  const apiPort = await listen(t, createApi({ getConnection() {
    calls++;
    return { ping() {}, execute() { return [[]]; }, release() {} };
  } }));
  const port = await listen(t, createConsole(apiPort, [], auth));
  const call = proxy(port);
  const health = '/console/api/health/db';
  const menu = '/console/api/v1/menu/query';
  assert.equal((await fetch('http://127.0.0.1:' + port + '/console')).status, 403);
  for (const extra of [{ Host: 'other.example.com' }, { 'X-Forwarded-Proto': 'http' }, { Origin: 'null' }]) {
    assert.equal((await call('/console', { extra })).status, 403);
  }
  assert.equal((await call('/console')).headers.location, '/console/login');
  assert.match((await call('/console/login')).data, /관리자 로그인/);
  assert.equal((await call('/console/config')).status, 401);
  assert.equal((await call(health)).status, 401);
  assert.equal((await call(menu, { method: 'POST', body: '{}' })).status, 401);
  assert.equal((await call('/console/login', login('wrong'))).status, 401);
  assert.equal(calls, 0);
  const result = await call('/console/login', login(password));
  assert.equal(result.status, 303);
  const cookie = result.headers['set-cookie'][0];
  assert.match(cookie, /^__Host-tenapi-console=[a-f0-9]{64}; Path=\/; Secure; HttpOnly; SameSite=Strict$/);
  const extra = { Cookie: cookie.split(';')[0] };
  assert.equal((await call('/console', { extra })).status, 200);
  assert.equal((await call('/health/db', { extra })).status, 404);
  assert.equal((await call(health, { extra })).status, 200);
  assert.equal((await call(menu, { method: 'POST', extra, body: '{}' })).status, 200);
  assert.equal((await call(menu, { method: 'POST', extra: { ...extra, Origin: 'https://other.example.com' }, body: '{}' })).status, 403);
  assert.equal(calls, 2);
  assert.equal((await call('/console/logout', { method: 'POST', extra })).status, 303);
  assert.equal((await call(health, { extra })).status, 401);
});

test('console limits repeated failed logins', async t => {
  const auth = { origin, admin, passwordHash: await hashPassword(password) };
  const call = proxy(await listen(t, createConsole(3000, [], auth)));
  for (let i = 0; i < 8; i++) assert.equal((await call('/console/login', login('wrong'))).status, 401);
  assert.equal((await call('/console/login', login(password))).status, 429);
});
