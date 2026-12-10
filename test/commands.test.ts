import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  canonicalJson,
  CommandStore,
  CommandTransaction,
  IdempotentCommands,
  OperationRecord,
  requestHash,
} from '../src/dandorak/domain/idempotency';
import { DomainError } from '../src/dandorak/domain/errors';
interface FixtureTransaction extends CommandTransaction {
  changes: string[];
  effects: Set<string>;
}
/** Test double only: serialized transactions with rollback, not a real engine/locking test. */
class TransactionFixture implements CommandStore<FixtureTransaction> {
  private records = new Map<string, OperationRecord>();
  changes: string[] = [];
  effects = new Set<string>();
  private queue: Promise<void> = Promise.resolve();
  async transaction<T>(work: (tx: FixtureTransaction) => Promise<T>): Promise<T> {
    const previous = this.queue;
    let release!: () => void;
    this.queue = new Promise((resolve) => {
      release = resolve;
    });
    await previous;
    const records = structuredClone(this.records);
    const changes = [...this.changes];
    const effects = new Set(this.effects);
    try {
      const result = await work({
        changes,
        effects,
        getOperationForUpdate: async (scope, key) => records.get(JSON.stringify([scope, key])),
        saveOperation: async (scope, key, record) => {
          records.set(JSON.stringify([scope, key]), record);
        },
      });
      this.records = records;
      this.changes = changes;
      this.effects = effects;
      return result;
    } finally {
      release();
    }
  }
}
const identity = {
  serviceId: 'ops',
  subject: 'verified-user',
  action: 'DDK-064',
  resourceKey: 'new-order',
};
test('canonical hash ignores object key order but preserves array order and values', () => {
  assert.equal(requestHash({ b: 2, a: 1 }), requestHash({ a: 1, b: 2 }));
  assert.notEqual(requestHash([1, 2]), requestHash([2, 1]));
  assert.notEqual(requestHash({ version: '1' }), requestHash({ version: '2' }));
  assert.throws(() => canonicalJson(Number.MAX_SAFE_INTEGER + 1));
  assert.throws(() => canonicalJson(Number.NaN));
});
test('concurrent retries yield one atomic write, one effects event and the same result', async () => {
  const store = new TransactionFixture();
  const commands = new IdempotentCommands(store);
  const options = {
    identity,
    key: 'request-1',
    input: { orderDate: '2026-12-11', version: '1' },
    authorize: async () => {},
    work: async (tx: FixtureTransaction) => {
      tx.changes.push('order+base-quote+payment+availability');
      tx.effects.add('order-accepted:1');
      return { orderId: '1', totalAmount: '9007199254740993' };
    },
  };
  const results = await Promise.all(Array.from({ length: 12 }, () => commands.execute(options)));
  assert.equal(results.filter((r) => !r.replayed).length, 1);
  assert.deepEqual(store.changes, ['order+base-quote+payment+availability']);
  assert.equal(store.effects.size, 1);
  for (const result of results)
    assert.deepEqual(result.result, { orderId: '1', totalAmount: '9007199254740993' });
  await assert.rejects(
    commands.execute({ ...options, input: { orderDate: '2026-12-12', version: '1' } }),
    { code: 'CONFLICT' }
  );
  await assert.rejects(
    commands.execute({
      ...options,
      authorize: async () => {
        throw new DomainError('FORBIDDEN', 403);
      },
    }),
    { code: 'FORBIDDEN' }
  );
  assert.equal(store.changes.length, 1);
});
test('a failed transaction retains neither mutations nor notification nor replay result', async () => {
  const store = new TransactionFixture();
  const commands = new IdempotentCommands(store);
  const base = { identity, key: 'request-2', input: {}, authorize: async () => {} };
  await assert.rejects(
    commands.execute({
      ...base,
      work: async (tx) => {
        tx.changes.push('partial-order');
        tx.effects.add('partial-notification');
        throw new Error('simulated failure');
      },
    })
  );
  assert.deepEqual(store.changes, []);
  assert.equal(store.effects.size, 0);
  const retried = await commands.execute({
    ...base,
    work: async (tx) => {
      tx.changes.push('complete');
      return { ok: true };
    },
  });
  assert.equal(retried.replayed, false);
  assert.deepEqual(store.changes, ['complete']);
});
test('same external key is isolated by verified service, user, action and object', async () => {
  const store = new TransactionFixture();
  const commands = new IdempotentCommands(store);
  const base = {
    identity,
    key: 'shared-key',
    input: {},
    authorize: async () => {},
    work: async () => ({ ok: true }),
  };
  for (const actor of [
    identity,
    { ...identity, serviceId: 'landing' },
    { ...identity, subject: 'other-user' },
    { ...identity, action: 'DDK-065' },
    { ...identity, resourceKey: 'existing-order' },
  ]) {
    assert.equal((await commands.execute({ ...base, identity: actor })).replayed, false);
  }
});
