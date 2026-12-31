import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createInternal } from '../../src/internal/operations.js';
import { resources } from '../../src/internal/resources/routes.js';
import { resourcesHandler } from '../../src/internal/resources/index.js';
import { stock } from '../../src/internal/resources/stock.js';
import { accounts, request } from '../../verification/s2/client.js';

const token = () => randomBytes(32).toString('hex');
async function listen(t, handler) {
  const [reader, writer] = accounts(token);
  const previous = { ...reader, service: 's1', token: token(), signingKey: token(), scopes: ['W023:read'] };
  const server = createInternal([reader, writer, previous], null, null, handler);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((r) => server.close(r)));
  async function check(req, status) {
    const res = await fetch('http://127.0.0.1:' + server.address().port + req.url, req.init);
    assert.equal(res.status, status, req.url);
    return res.json();
  }
  return { reader, writer, previous, check };
}
test('S2 method, URL, role and credential matrix covers every approved route', async (t) => {
  const called = [];
  const { reader, writer, previous, check } = await listen(t, async (r) => {
    called.push(r.id);
    return { status: 200, data: true };
  });
  const spec = readFileSync('docs/dandorak_web-api-gap-analysis.md', 'utf8');
  const approved = [...spec.matchAll(/^\|(W\d+)\|S2 ([^|]+)\|`([^`]+)`/gm)].map((m) => m.slice(1));
  assert.equal(approved.length, 24);
  assert.deepEqual(
    resources.map((r) => [r.id, r.role, r.method + ' ' + r.template]),
    approved
  );
  const official = [token(), token()];
  for (const r of resources) {
    const n = Number(r.id.slice(1)),
      client = r.write ? writer : reader;
    for (const credential of official) await check(request({ ...client, token: credential }, n), 401);
    await check(request(previous, n), 403);
    await check(request(r.write ? reader : writer, n), 403);
    await check(request(client, n), 200);
  }
  assert.deepEqual(
    called,
    resources.map((r) => r.id)
  );
});
test('body, operation key and signature cannot be reused or changed; mixed writer rejected', async (t) => {
  const { writer, check } = await listen(t, async () => ({ status: 200, data: true }));
  const req = request(writer, 53, { role: 2 });
  await check(req, 200);
  await check(req, 401);
  const other = request(writer, 53, { role: 2 });
  other.init.headers['idempotency-key'] = randomUUID();
  await check(other, 401);
  const body = request(writer, 53, { role: 2 });
  body.init.body = '{"role":4}';
  await check(body, 401);
  assert.throws(() => createInternal([{ ...writer, scopes: [...writer.scopes, 'W023:read'] }]));
});
test('invalid input and disabled writes fail before opening a connection', async (t) => {
  const { writer, reader, check } = await listen(t, resourcesHandler(null, null));
  for (const [n, v] of [
    [41, { name: 'x', base_unit: 'g', unit_type: 'UNKNOWN' }],
    [45, { price: 1, quantity: 0, unit: 'g' }],
    [48, { yield_qty: -1 }],
    [53, { role: 5 }],
    [57, {}],
    [58, { phone: 'bad' }],
    [59, { officialName: '', phone: '', channelNickname: '' }]
  ]) {
    await check(request(writer, n, v), 400);
  }
  await check(request(reader, 44, { startDate: '2025-02-29' }), 400);
  await check(request(writer, 53, { role: 2 }, 1, 'bad'), 400);
  assert.equal((await check(request(writer, 53, { role: 2 }), 503)).error.code, 'WRITES_DISABLED');
});
test('cost validates yield first and returns the first missing price in item order using two queries', async () => {
  const cost = async (yield_qty) => {
    let count = 0;
    const run = async () => (++count === 1 ? [{ yield_qty }] : [{ ingredient_id: 7 }, { ingredient_id: 2 }]);
    await assert.rejects(stock(run, 'W052', { id: 1 }), (e) =>
      yield_qty
        ? e.code === 'PRICE_NOT_FOUND' && e.details.ingredient_id === 7
        : e.code === 'INVALID_YIELD_QTY'
    );
    assert.equal(count, yield_qty ? 2 : 1);
  };
  await cost(0);
  await cost(1);
});

test('unknown commit never retries work, and pending or committed claims are only read', async () => {
  const { command } = await import('../../src/internal/resources/commands.js');
  let receipt,
    executions = 0,
    destroyed = 0;
  const pool = {
    getConnection: async () => ({
      query: async () => {},
      beginTransaction: async () => {},
      async execute(sql, args) {
        if (sql.startsWith('INSERT')) {
          if (receipt) throw Object.assign(new Error(), { code: 'ER_DUP_ENTRY' });
          receipt = { request_hash: args[4], claim_id: args[5], status: 'PENDING', active_claim: 1 };
        } else if (sql.startsWith('UPDATE')) {
          receipt.status = args[0];
          receipt.outcome = JSON.parse(args[1]);
          return [{ affectedRows: 1 }];
        } else return [[receipt]];
      },
      commit: async () => {
        throw Error('acknowledgement lost');
      },
      destroy() {
        destroyed++;
      },
      release() {}
    })
  };
  const key = randomUUID();
  const submit = () =>
    command(
      pool,
      { service: 'web', subject: 'owner', tenant: 'tenant' },
      key,
      'W041',
      { name: 'example' },
      async () => ({ id: ++executions })
    );
  await assert.rejects(submit(), /acknowledgement lost/);
  assert.equal(destroyed, 1);
  assert.deepEqual(await submit(), { status: 200, data: { id: 1 } });
  receipt.status = 'PENDING';
  assert.equal((await submit()).status, 202);
  assert.equal(executions, 1);
});
