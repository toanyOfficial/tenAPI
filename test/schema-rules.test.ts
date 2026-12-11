import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decimalUnits, wholeWonFromDecimal } from '../src/dandorak/domain/decimal';
import { recalculateLedger } from '../src/dandorak/domain/ledger';
import { databaseSettings } from '../src/config/database-config';
test('DECIMAL values preserve fractional precision; fractional KRW never silently rounds', () => {
  assert.equal(decimalUnits('12345678901234.5678', 4), 123456789012345678n);
  assert.equal(decimalUnits('-1.25', 2), -125n);
  assert.equal(wholeWonFromDecimal('100.00'), '100');
  assert.throws(() => wholeWonFromDecimal('100.01'), { code: 'CONTRACT_UNRESOLVED' });
  assert.throws(() => decimalUnits('1.234', 2));
});
test('ledger recalculates subsequent balances exactly with signed adjustments', () => {
  const changes = [
    { id: '1', orderAmount: '100', paymentAmount: '40', adjustmentAmount: '-10' },
    { id: '2', orderAmount: '0', paymentAmount: '80', adjustmentAmount: '5' },
  ];
  const result = recalculateLedger('9007199254740993', changes);
  assert.equal(result.rows[0]?.previousBalance, '9007199254740993');
  assert.equal(result.rows[0]?.currentBalance, '9007199254741043');
  assert.equal(result.rows[1]?.previousBalance, '9007199254741043');
  assert.equal(result.closingBalance, '9007199254740968');
  assert.throws(() => recalculateLedger('0', [changes[0]!, changes[0]!]));
});
test('DB settings use the same required connection fields in every runtime environment', () => {
  assert.equal(databaseSettings({}), undefined);
  assert.equal(databaseSettings({ DB_ENABLED: 'false' }), undefined);
  assert.throws(() => databaseSettings({ DB_ENABLED: 'yes' }));
  assert.throws(() => databaseSettings({ DB_ENABLED: 'true' }));
  const env = {
    DB_ENABLED: 'true',
    DB_HOST: '127.0.0.1',
    DB_USER: 'test',
    DB_PASSWORD: 'synthetic-test-only',
    DB_NAME: 'platform_api_test',
  };
  const expected = {
    enabled: true,
    host: '127.0.0.1',
    port: 3306,
    user: 'test',
    password: 'synthetic-test-only',
    database: 'platform_api_test',
  };
  for (const NODE_ENV of ['production', 'development', 'test'])
    assert.deepEqual(databaseSettings({ ...env, NODE_ENV }), expected);
  for (const key of ['DB_HOST', 'DB_USER', 'DB_PASSWORD', 'DB_NAME'])
    assert.throws(() => databaseSettings({ ...env, [key]: '' }));
  for (const DB_PORT of ['0', '65536', 'invalid'])
    assert.throws(() => databaseSettings({ ...env, DB_PORT }));
  assert.equal(databaseSettings({ ...env, DB_PORT: '3307' })?.port, 3307);
});
