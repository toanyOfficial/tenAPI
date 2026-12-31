import test from 'node:test';
import assert from 'node:assert/strict';
import { decide } from '../../verification/report.js';

test('no missing, duplicate, skipped or failed mandatory evidence can pass', () => {
  const row = { id: 'first', status: 'PASS' };
  assert.ok(decide(['first'], [row]));
  assert.ok(!decide([], []));
  assert.ok(!decide(['first', 'second'], [row, row]));
  assert.ok(!decide(['first', 'second'], [row]));
  for (const status of ['BLOCKED', 'MANUAL', 'FAIL', 'PENDING', 'N/A', undefined]) {
    assert.ok(!decide(['first'], [{ ...row, status }]));
  }
});
