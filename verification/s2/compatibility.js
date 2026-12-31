import assert from 'node:assert/strict';
import { readFileSync, symlinkSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { archive, start } from '../sandbox.js';

const baseline = '2cabf93e79f8ddca64aed291b19dc03aeb0ae719';

// Freeze both the S1 server and its client. Both are SELECT-only on the same fixture.
export async function reference(temp, env, account, cleanup, report) {
  const dir = temp + '/s1';
  archive('.', baseline, dir, [
    'src',
    'package.json',
    'package-lock.json',
    'verification/contracts/dandorak_web/cases.js'
  ]);
  for (const prefix of ['', 'src/internal/']) {
    const lock = prefix + 'package-lock.json';
    assert.deepEqual(readFileSync(dir + '/' + lock), readFileSync(lock));
    symlinkSync(resolve(prefix + 'node_modules'), dir + '/' + prefix + 'node_modules');
  }
  const { reads } = await import(pathToFileURL(dir + '/src/internal/routes.js'));
  const { signed } = await import(pathToFileURL(dir + '/verification/contracts/dandorak_web/cases.js'));
  assert.equal(reads.length, 37);
  const base = await start(dir, process.execPath, ['src/internal/main.js'], env, cleanup, 'INTERNAL_PORT');
  report.s1Baseline = baseline;
  async function capture(server, route) {
    const { url, init } = signed(account, route);
    const res = await fetch(server + url, init);
    assert.equal(res.status, 200);
    return {
      status: res.status,
      type: res.headers.get('content-type'),
      cache: res.headers.get('cache-control'),
      body: await res.json()
    };
  }
  async function collect() {
    const result = {};
    for (const route of reads) {
      report.phase = 'reference:' + route.id;
      result[route.id] = await capture(base, route);
    }
    return result;
  }
  const before = await collect();
  return async (candidate, stage) => {
    const expected = stage === 'before' ? before : await collect();
    for (const route of reads) {
      report.phase = 'compare:' + stage + ':' + route.id;
      const actual = await capture(candidate, route);
      assert.deepEqual(actual, expected[route.id]);
      if (stage === 'after' && !['W024', 'W026'].includes(route.id))
        assert.deepEqual(actual, before[route.id]);
    }
    if (stage === 'after') assert.notDeepEqual(expected.W026, before.W026);
    report['s1_' + stage] = reads.length;
  };
}
