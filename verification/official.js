import { isolation } from './internal.js';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import {
  baseline,
  consumer,
  image,
  run,
  prepare,
  database,
  seed,
  start,
  token,
  cleanEnv
} from './sandbox.js';
import { capture, screen } from './contracts/dandorak_official/menu.js';

export function digest(data) {
  return createHash('sha256').update(JSON.stringify(data)).digest('hex');
}

export async function verifyOfficial(report) {
  const cleanup = new AsyncDisposableStack();
  try {
    const temp = mkdtempSync(join(tmpdir(), 'tenapi-s0-'));
    cleanup.defer(() => rmSync(temp, { recursive: true, force: true }));
    report.phase = 'prepare';
    const bun = process.env.BUN_BIN || 'bun';
    Object.assign(report, { baseline, consumer, image, bun: run(bun, ['--version']), node: process.version });
    prepare(temp);
    const cwd = temp + '/official';
    report.phase = 'consumer-test';
    run(process.execPath, ['--test', 'scripts/menu.test.mjs'], { cwd, env: cleanEnv });
    report.phase = 'docker';
    const fixture = await database(temp, cleanup);
    const spec = temp + '/old/docs/dandorak_official.openapi.yaml';
    assert.equal(readFileSync(spec, 'utf8'), readFileSync('docs/dandorak_official.openapi.yaml', 'utf8'));
    const credentials = { MENU_TOKEN: token(), HEALTH_TOKEN: token() };
    const results = {};
    for (const side of ['reference', 'candidate']) {
      report.phase = side + '-mysql';
      const db = await seed(fixture, temp, side);
      const dir = side === 'reference' ? temp + '/old' : '.';
      const api = await start(dir, process.execPath, ['src/main.js'], { ...db, ...credentials }, cleanup);
      // Use the exact exported Express app and constrain the test listener to loopback.
      const web = await start(
        cwd,
        bun,
        [
          '-e',
          'import {app} from "./server.js"; app.listen(Number(process.env.PORT),"127.0.0.1",()=>console.log("ready"))'
        ],
        { TEN_API_URL: api, TEN_API_TOKEN: credentials.MENU_TOKEN },
        cleanup
      );
      report.phase = side + '-http';
      const data = await capture(api, web, credentials, spec);
      report[side] = { cases: Object.keys(data).length, sha256: digest(data) };
      if (side === 'reference') {
        const expected = readFileSync(
          'verification/contracts/dandorak_official/baseline.sha256',
          'utf8'
        ).trim();
        report.phase = 'baseline';
        assert.equal(report.reference.sha256, expected, 'baseline drift');
      } else {
        assert.deepEqual(Object.keys(data), Object.keys(results.reference));
        for (const key of Object.keys(data)) {
          report.phase = 'comparison:' + key;
          assert.deepEqual(data[key], results.reference[key]);
        }
      }
      results[side] = data;
      report.phase = side + '-browser';
      const ui = await screen(web);
      report[side].screen = digest(ui);
      if (side === 'candidate') assert.equal(report.reference.screen, report.candidate.screen);
      if (side === 'candidate') {
        report.phase = 'isolation';
        await isolation(fixture, temp, api, web, credentials, report);
        report.internalRestarts = 2;
      }
    }
    report.phase = 'cleanup';
  } finally {
    await cleanup.disposeAsync();
  }
}
