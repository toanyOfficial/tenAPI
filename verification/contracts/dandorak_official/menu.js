import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import Ajv from 'ajv/dist/2020.js';
import { chromium } from 'playwright-core';

const menu = '/v1/menu/query';
const health = '/health/db';
const ids = [1, 2, 3, 4, 8, 9];
const base = { imageIds: ids };

// Validate both releases against the frozen contract, never against a candidate schema.
function schemas(path) {
  const spec = parse(readFileSync(path, 'utf8'));
  const ajv = new Ajv({ strict: false });
  const checks = new Map();
  for (const [route, method] of [
    [menu, 'post'],
    [health, 'get']
  ]) {
    for (const [status, response] of Object.entries(spec.paths[route][method].responses)) {
      const schema = response.content['application/json'].schema;
      checks.set(route + status, ajv.compile({ components: spec.components, ...schema }));
    }
  }
  return checks;
}

async function request(url, init, status) {
  const res = await fetch(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(14000) });
  const body = await res.json();
  assert.equal(res.status, status, 'unexpected HTTP status for ' + new URL(url).pathname);
  const headers = Object.fromEntries(
    ['content-type', 'cache-control', 'www-authenticate'].map((key) => [key, res.headers.get(key)])
  );
  return { status: res.status, headers, body };
}

export async function capture(api, web, credentials, schemaPath) {
  const checks = schemas(schemaPath);
  const results = {};
  async function call(label, data, status = 200, auth, type = 'application/json') {
    const route = data === undefined ? health : menu;
    const key = auth ?? (route === health ? credentials.HEALTH_TOKEN : credentials.MENU_TOKEN);
    const headers = { 'content-type': type };
    if (key) headers.authorization = 'Bearer ' + key;
    const result = await request(
      api + route,
      {
        method: route === health ? 'GET' : 'POST',
        headers,
        body: typeof data === 'string' || Buffer.isBuffer(data) ? data : JSON.stringify(data)
      },
      status
    );
    const check = checks.get(route + status);
    assert.ok(check?.(result.body), 'OpenAPI violation: ' + label);
    assert.equal(result.headers['cache-control'], 'no-store');
    if (status === 401) assert.equal(result.headers['www-authenticate'], 'Bearer');
    results[label] = result;
  }
  await call('ping');
  await call('default', base);
  await call('duplicate', { imageIds: [1, ...ids] });
  assert.deepEqual(results.duplicate, results.default);
  for (const sort of ['price_asc', 'price_desc']) await call(sort, { ...base, sort });
  await call('category', { ...base, categories: [7, 1, 7] });
  await call('bounds', { ...base, minPrice: 120000, maxPrice: 9000.5 });
  await call('equal', { ...base, minPrice: 16000, maxPrice: 16000, categories: [7] });
  await call('zero', { imageIds: [...ids, 5] });
  await call('empty', { imageIds: [] });
  await call('no-match', { ...base, categories: [2] });
  const { categories, items } = results.default.body;
  assert.deepEqual(
    items.map((i) => i.id),
    [1, 2, 9, 1, 3, 3, 4]
  );
  assert.deepEqual(items[0].includedItems, [
    { id: 108, name: '상품108' },
    { id: 5, name: '상품5' }
  ]);
  assert.deepEqual(
    categories.map((c) => [c.id, c.minPrice, c.maxPrice]),
    [
      [1, 12000, 16000],
      [2, null, null],
      [7, 9000, 50000],
      [9, 10000, 10000]
    ]
  );
  assert.deepEqual(results.equal.body.categories, categories);
  assert.equal(results.zero.body.categories[2].minPrice, 0);
  assert.ok(results.empty.body.categories.every((c) => c.minPrice === null && c.maxPrice === null));
  for (const [label, data] of Object.entries({
    extra: { ...base, admin: true },
    wrongType: { ...base, minPrice: '9000' },
    badSort: { ...base, sort: 'other' },
    invalidId: { imageIds: [-1] },
    invalidCategory: { ...base, categories: [10] },
    malformed: '{',
    utf8: Buffer.from([255]),
    missing: {}
  }))
    await call(label, data, 400);
  const limit = JSON.stringify(base).padEnd(1024 * 1024);
  await call('limit', limit);
  await call('overflow', limit + ' ', 400);
  await call('mime', base, 415, undefined, 'text/plain');
  for (const [kind, body, other] of [
    ['menu', base, credentials.HEALTH_TOKEN],
    ['health', undefined, credentials.MENU_TOKEN]
  ]) {
    for (const [reason, key] of [
      ['absent', ''],
      ['invalid', 'invalid'],
      ['swapped', other]
    ]) {
      await call(kind + '-' + reason, body, 401, key);
    }
  }
  for (const path of [menu, health + '?extra=1', '/unknown']) {
    results[path] = await request(api + path, {}, 404);
  }
  for (const query of [
    '',
    '?categories=7,1,7',
    '?categories=7&categories=1,2',
    '?sort=price_asc',
    '?sort=price_desc',
    '?sort=unknown',
    '?maxPrice=',
    '?maxPrice=9000.5&minPrice=110000',
    '?categories=2',
    '?imageIds=119'
  ]) {
    results['web' + query] = await request(web + '/api/menu' + query, {}, 200);
  }
  assert.deepEqual(results.web, results['web?imageIds=119']);
  assert.deepEqual(
    results.web.body.items.map((i) => i.item_price),
    items.map((i) => i.price)
  );
  results.webHealth = await request(web + '/api/health', {}, 200);
  return results;
}

export async function screen(web) {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_BIN || '/usr/bin/chromium' });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 3200 } });
    page.setDefaultTimeout(15000);
    let calls = 0;
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== web) return route.abort();
      if (url.pathname === '/api/menu') calls++;
      return route.continue();
    });
    await page.goto(web + '/menu?category=' + encodeURIComponent('특선'));
    const cards = page.locator('.menu-item-card');
    await cards.first().waitFor();
    assert.equal(await cards.count(), 7);
    assert.match(await page.locator('#menu-results').innerText(), /식혜/);
    // Lazy images replace visible fallback text asynchronously on each render.
    const snapshot = async () => {
      await page.waitForFunction(() => {
        const photos = [...document.querySelectorAll('#menu-results .menu-photo-placeholder')];
        return photos.length > 0 && photos.every((photo) => photo.classList.contains('has-menu-photo'));
      });
      return page.locator('#menu-results').innerText();
    };
    const results = [await snapshot()];
    const photo = page.locator('button[data-menu-image-src]').first();
    await photo.click();
    await page.waitForFunction(() => document.querySelector('#menu-image-modal-img').naturalWidth > 0);
    await page.keyboard.press('Escape');
    for (const sort of ['price_desc', 'price_asc']) {
      const previousCard = await cards.first().elementHandle();
      const [response] = await Promise.all([
        page.waitForResponse((r) => r.url().includes('sort=' + sort)),
        page.locator('input[value="' + sort + '"]').evaluate((el) => el.click())
      ]);
      await response.finished();
      await page.waitForFunction((card) => !card.isConnected, previousCard);
      await previousCard.dispose();
      const expected = sort === 'price_desc' ? [1, 3, 3, 4, 9, 1, 2] : [2, 1, 9, 4, 3, 3, 1];
      assert.deepEqual(await cards.locator('h3').allTextContents(), expected.map((id) => '상품' + id));
      results.push(await snapshot());
    }
    const before = calls;
    await page.evaluate(() => {
      const elements = document.querySelectorAll('input[name="menu-category"]');
      for (const el of elements) el.checked = false;
      elements[0].dispatchEvent(new Event('change', { bubbles: true }));
    });
    await cards.first().waitFor({ state: 'detached' });
    assert.equal(calls, before);
    await page.locator('input[name="menu-category"][value="7"]').evaluate((el) => el.click());
    await cards.first().waitFor();
    assert.equal(await cards.count(), 3);
    results.push(await snapshot());
    return results;
  } finally {
    await browser.close();
  }
}
