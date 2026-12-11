// Runs a real compiled server with a temporary administrator and DB disabled. Never uses a project .env.
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';
const artifactPath = resolve('.test-results/console');
await mkdir(artifactPath, { recursive: true });
const reservation = createServer().listen(0, '127.0.0.1');
await once(reservation, 'listening');
const port = reservation.address().port;
await new Promise(resolve => reservation.close(resolve));
const cwd = await mkdtemp(join(tmpdir(), 'tenapi-console-browser-'));
const secret = randomBytes(32).toString('hex'), password = randomBytes(24).toString('hex') + '@#';
await writeFile(join(cwd, '.env'), `ADMIN_ID=console-reviewer\nADMIN_PASSWORD='${password}'\nSESSION_SECRET=${secret}\n`, { mode: 0o600 });
const child = spawn(process.execPath, [resolve('dist/main.js')], {
  cwd, env: { PATH: process.env.PATH, NODE_ENV: 'test', PORT: String(port), DB_ENABLED: 'false' }, stdio: ['ignore','pipe','pipe'],
});
const ended = once(child, 'exit');
let browser;
try {
  let ready = false;
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null) throw new Error('Compiled server stopped before startup');
    try { if ((await fetch(`http://127.0.0.1:${port}/health/live`)).ok) { ready = true; break; } } catch {}
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  assert.ok(ready);
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined);
  browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}), args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1050 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(`http://127.0.0.1:${port}/`);
  await page.getByRole('heading', { name: '콘솔 로그인' }).waitFor();
  assert.equal(new URL(page.url()).pathname, '/console/login');
  await page.screenshot({ path: join(artifactPath, 'login-desktop.png'), fullPage: true });
  await page.getByLabel('관리자 아이디').fill('console-reviewer');
  await page.getByLabel('비밀번호', { exact: true }).fill(password);
  await page.getByRole('button', { name: '로그인' }).click();
  await page.getByRole('heading', { name: 'API, 눈으로 확인하고 테스트하기' }).waitFor();
  await page.getByRole('button', { name: '요청 보내기' }).waitFor();
  await page.locator('#field-query-province').fill('서울특별시');
  await page.locator('#field-query-district').fill('강남구');
  await page.getByRole('button', { name: '요청 보내기' }).click();
  await page.locator('#response-status').filter({ hasText: '503' }).waitFor();
  assert.match(await page.locator('#response-json').innerText(), /NOT_READY/);
  assert.equal(await page.locator('#api-count').innerText(), '127');
  assert.ok((await page.locator('#live-status').innerText()).includes('정상'));
  await page.screenshot({ path: join(artifactPath, 'console-response-desktop.png'), fullPage: true });
  await page.getByLabel('API 검색').fill('DDK-064');
  await page.locator('#api-list .api-item').first().click();
  assert.equal(await page.locator('#write-confirm').isVisible(), true);
  assert.equal(await page.locator('#confirm-write').isChecked(), false);
  assert.ok(await page.locator('#idempotency-key').inputValue());
  await page.getByLabel('API 검색').fill('DDK-133');
  await page.locator('#api-list .api-item').first().click();
  await page.screenshot({ path: join(artifactPath, 'console-desktop.png'), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: join(artifactPath, 'console-mobile.png'), fullPage: true });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
  await page.setViewportSize({ width: 1440, height: 1050 });
  await page.getByRole('button', { name: '로그아웃' }).click();
  await page.getByRole('heading', { name: '콘솔 로그인' }).waitFor();
  assert.equal((await page.request.get(`http://127.0.0.1:${port}/console/api/catalog`)).status(), 401);
  assert.deepEqual(errors, []);
  console.log('Browser checks passed: root redirect, quoted plaintext .env login, generated forms, real API error response, write confirmation, desktop/mobile layout, logout.');
} finally {
  await browser?.close();
  child.kill('SIGTERM');
  await Promise.race([ended, new Promise(resolve => setTimeout(resolve, 5000).unref())]);
  if (child.exitCode === null) child.kill('SIGKILL');
  await rm(cwd, { recursive: true, force: true });
}
