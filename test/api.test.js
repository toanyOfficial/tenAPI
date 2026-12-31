import test from 'node:test';
import assert from 'node:assert/strict';
import { client } from './client.js';
import { createApi } from '../src/api.js';
import { normalize } from '../src/menu.js';

test('normalization defaults, deduplication, rounding and bounds', () => {
  assert.deepEqual(normalize({ imageIds: [] }).filters,
    { categories: [], minPrice: 9000, maxPrice: 50000, sort: 'category' });
  assert.deepEqual(normalize({ imageIds: [3,3], categories: [9,1,9], minPrice: 120000, maxPrice: 400 }),
    { imageIds: [3], filters: { categories: [9,1], minPrice: 9000, maxPrice: 100000, sort: 'category' } });
  assert.equal(normalize({ imageIds: [], minPrice: 9000.5 }).filters.minPrice, 9001);
});

test('auth and validation precede DB access', async t => {
  assert.throws(() => createApi({}, { menuToken: 'same', healthToken: 'same' }));
  let calls = 0;
  const request = await client(t, { getConnection() { calls++; throw Error(); } });
  for (const response of [await request({}, 'health'), await request(undefined, 'menu'), await request({}, '')]) {
    assert.equal(response.status, 401);
    assert.equal(response.headers.get('www-authenticate'), 'Bearer');
    assert.equal(response.headers.get('cache-control'), 'no-store');
  }
  assert.equal((await request({}, 'menu', 'text/plain')).status, 415);
  for (const input of ['{', null, {}, { imageIds: [0] }, { imageIds: [2147483648] },
    ...[{ categories: [10] }, { categories: ['1'] }, { extra: true }, { sort: 'random' },
      { minPrice: null }, { maxPrice: '10000' }].map(x => ({ imageIds: [], ...x }))]) {
    assert.equal((await request(input)).status, 400);
  }
  assert.equal(calls, 0);
});

test('connection failure is sanitized for both endpoints', async t => {
  const request = await client(t, { getConnection() { throw Error('secret'); } });
  const menu = await request({ imageIds: [] });
  assert.equal(menu.status, 503);
  assert.deepEqual(menu.body, { ok: false, code: 'DB_UNAVAILABLE', message: 'Database unavailable' });
  const health = await request();
  assert.equal(health.status, 503);
  assert.deepEqual(health.body, { ok: false });
});

test('ping and component failures release connection and never return partial output', async t => {
  let released = 0;
  const results = [[], [{ parts: '[1]' }]];
  const request = await client(t, { getConnection: () => ({
    release() { released++; },
    ping() { throw Error('private'); },
    execute() {
      if (!results.length) throw Error('private');
      return [results.shift()];
    }
  }) });
  assert.equal((await request()).status, 503);
  const menu = await request({ imageIds: [1] });
  assert.equal(menu.status, 500);
  assert.deepEqual(menu.body, { ok: false, code: 'MENU_QUERY_FAILED', message: 'Menu query failed' });
  assert.equal(released, 2);
});
