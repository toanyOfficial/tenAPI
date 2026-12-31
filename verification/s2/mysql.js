import { costSql } from '../../src/internal/resources/stock.js';
import assert from 'node:assert/strict';
import { randomUUID, createHmac } from 'node:crypto';
import { request } from './client.js';
import { resources } from '../../src/internal/resources/routes.js';

export async function exercise(base, [reader, writer], db, report, official) {
  const visited = new Set();
  async function call(n, input = {}, id = 1, status = 200, key, account) {
    report.phase = 's2:W0' + n;
    const route = resources.find((r) => r.id === 'W0' + n);
    const { url, init } = request(account ?? (route.write ? writer : reader), n, input, id, key);
    const response = await fetch(base + url, init);
    const body = await response.json();
    assert.ok(
      [status].flat().includes(response.status),
      n + ' ' + response.status + ' ' + (body.error?.code ?? '')
    );
    if (response.status === 200) visited.add(n);
    return body.data ?? body.error;
  }
  async function receipt(key, state) {
    const url = '/v1/operations/' + key,
      stamp = String(Date.now()),
      nonce = randomUUID();
    const sig = createHmac('sha256', Buffer.from(writer.signingKey, 'hex'))
      .update(
        ['tenapi-internal', writer.service, writer.tenant, 'owner', 'GET', url, stamp, nonce].join('\n')
      )
      .digest('hex');
    const res = await fetch(base + url, {
      headers: {
        authorization: 'Bearer ' + writer.token,
        'x-service': writer.service,
        'x-tenant': writer.tenant,
        'x-subject': 'owner',
        'x-signature': sig,
        'x-timestamp': stamp,
        'x-nonce': nonce
      },
      signal: AbortSignal.timeout(5000)
    });
    assert.equal((await res.json()).data.status, state);
  }
  const rice = { name: 'rice', base_unit: 'g', unit_type: 'WEIGHT' };
  const key = randomUUID();
  const pair = await Promise.all([
    call(41, rice, 1, [200, 202], key),
    call(41, rice, 1, [200, 202], key),
    official()
  ]);
  const created = await call(41, rice, 1, 200, key);
  assert.ok(pair.slice(0, 2).some((row) => row.id === created.id));
  await receipt(key, 'COMMITTED');
  await call(41, { ...rice, name: 'different' }, 1, 409, key);
  assert.deepEqual(await call(40), [created]);
  await call(42, { name: 'rice2' }, created.id);
  const ingredient_id = created.id;
  const conversion = { ingredient_id, unit_name: 'kg', to_base_unit: 1000 };
  const units = await Promise.all([call(37, conversion, 1, [200, 409]), call(37, conversion, 1, [200, 409])]);
  assert.equal(units.filter((u) => u.id).length, 1);
  const [unit] = await call(36, { ingredient_id });
  await call(38, { unit_name: 'bag' }, unit.id);
  const recipe = await call(47, { dandorak_item_id: 1, yield_qty: 1 });
  await call(47, { dandorak_item_id: 1, yield_qty: 1 }, 1, 409);
  await call(48, { yield_qty: 0 }, recipe.id, 400);
  await call(48, { yield_qty: 2 }, recipe.id);
  const item = await call(49, { ingredient_id, input_qty: 1, input_unit: 'bag' }, recipe.id);
  assert.equal(item.normalized_qty, 1000);
  assert.equal((await call(52, {}, recipe.id, 422)).code, 'PRICE_NOT_FOUND');
  await call(50, { input_qty: 0.5 }, item.id);
  assert.equal((await call(46, { dandorak_item_id: 1 })).items[0].normalized_qty, 500);
  await call(45, { price: 100, quantity: 1, unit: 'unknown' }, ingredient_id, 422);
  assert.deepEqual(await call(44, {}, ingredient_id), []);
  for (const price of [2000, 4000]) await call(45, { price, quantity: 2, unit: 'bag' }, ingredient_id);
  assert.deepEqual(
    (await call(44, {}, ingredient_id)).map((r) => r.price_per_base_unit),
    [2, 1]
  );
  const [plan] = await db.query('EXPLAIN ' + costSql, [recipe.id, recipe.id]);
  assert.ok(plan.length > 0 && !plan.some((row) => row.select_type === 'DEPENDENT SUBQUERY'));
  report.pricePlanRows = plan.length;
  const [cost] = await Promise.all([call(52, {}, recipe.id), official()]);
  assert.equal(cost.total_cost_per_recipe, 1000);
  assert.equal(cost.cost_per_serving, 500);
  await call(43, {}, ingredient_id, 409);
  await call(51, {}, item.id);
  await call(39, {}, unit.id);
  await call(43, {}, (await call(41, { ...rice, name: 'unused' })).id);
  assert.equal((await call(53, { role: 2 })).action, 'insert');
  assert.equal((await call(53, { role: 3 })).action, 'update');
  await call(53, { role: 5 }, 1, 400);
  const [[schedule]] = await db.query(
    "SELECT count(*) n,max(role) role FROM dandorak_schedule WHERE employee_id=1 AND date='2026-11-01'"
  );
  assert.deepEqual([schedule.n, schedule.role], [1, 3]);
  const issuer = {
    officialName: 'fixture',
    phone: '',
    channelNickname: 'test',
    businessNo: '123',
    primaryEmail: 'test@example.invalid'
  };
  const bad = randomUUID();
  await call(59, { ...issuer, officialName: '123' }, 1, 409, bad);
  await receipt(bad, 'FAILED');
  for (const table of ['vendor_master', 'vendor_keyword'])
    assert.equal((await db.query('SELECT COUNT(*) n FROM ' + table))[0][0].n, 0);
  const { vendorId } = await call(59, issuer);
  assert.equal((await call(55, {}, vendorId)).keywords.length, 3);
  const { keywordId } = await call(56, { keyword: 'New   Alias' }, vendorId);
  assert.equal((await call(54, { keyword: 'new alias' }))[0].keywordCount, 4);
  await call(57, { vendorId: vendorId + 1 }, keywordId, 404);
  await call(57, { vendorId }, keywordId);
  await call(58, { memo: 'updated' }, vendorId);
  const detail = await call(55, {}, vendorId);
  assert.equal(detail.master.memo, 'updated');
  assert.equal(detail.master.channelNickname, 'test');
  assert.equal(detail.keywords.length, 3);
  assert.equal(visited.size, 24);
  report.s2Routes = visited.size;
  return async function verifyRestart(restarted) {
    const { url, init } = request(writer, 41, rice, 1, key);
    const response = await fetch(restarted + url, init);
    assert.equal(response.status, 200);
    assert.deepEqual((await response.json()).data, created);
    assert.equal((await db.query('SELECT COUNT(*) n FROM ingredient'))[0][0].n, 1);
    report.replayAfterRestart = true;
  };
}
