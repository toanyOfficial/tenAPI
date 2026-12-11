import { createHash } from 'node:crypto';
import { DomainError, requireRule } from './errors';
export type JsonValue =
  | null
  | boolean
  | number
  | string
  | JsonValue[]
  | { [key: string]: JsonValue };
export function canonicalJson(value: JsonValue, depth = 0): string {
  requireRule(depth <= 32);
  if (value === null || typeof value === 'string' || typeof value === 'boolean')
    return JSON.stringify(value);
  if (typeof value === 'number') {
    requireRule(
      Number.isFinite(value) && (!Number.isInteger(value) || Number.isSafeInteger(value))
    );
    return JSON.stringify(value);
  }
  if (Array.isArray(value))
    return '[' + value.map((v) => canonicalJson(v, depth + 1)).join(',') + ']';
  requireRule(
    typeof value === 'object' &&
      (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null)
  );
  return (
    '{' +
    Object.keys(value)
      .sort()
      .map((key) => JSON.stringify(key) + ':' + canonicalJson(value[key]!, depth + 1))
      .join(',') +
    '}'
  );
}
export function requestHash(input: JsonValue): string {
  return createHash('sha256').update(canonicalJson(input)).digest('hex');
}
export interface OperationRecord {
  hash: string;
  result: JsonValue;
}
/** Adapter MUST serialize same-scope/key reservations, even for absent rows, and enforce a
 * unique key in the existing DB. All business writes and result save share one transaction.
 * The MySQL adapter uses only the supplied operation tables; there is no production memory fallback.
 */
export interface CommandTransaction {
  getOperationForUpdate(
    scope: string,
    key: string,
    hash?: string
  ): Promise<OperationRecord | undefined>;
  saveOperation(scope: string, key: string, record: OperationRecord): Promise<void>;
}
export interface CommandStore<Tx extends CommandTransaction> {
  transaction<T>(work: (tx: Tx) => Promise<T>): Promise<T>;
}
export interface CommandIdentity {
  /** Client and actor labels come from trusted loopback metadata; the action and resource come from the API implementation. */
  clientId: string;
  actorId: string;
  action: string;
  resourceKey: string;
}
export class IdempotentCommands<Tx extends CommandTransaction> {
  constructor(private readonly store: CommandStore<Tx>) {}
  async execute(options: {
    identity: CommandIdentity;
    key: string;
    /** Validated effect-bearing body, path, query and version must all be included. */
    input: JsonValue;
    /** Re-check role/ownership before returning either a replay or a new result. */
    authorize: () => Promise<void>;
    work: (tx: Tx) => Promise<JsonValue>;
  }): Promise<{ result: JsonValue; replayed: boolean }> {
    requireRule(/^[\x21-\x7e]{1,128}$/.test(options.key));
    await options.authorize();
    const { clientId, actorId, action, resourceKey } = options.identity;
    requireRule([clientId, actorId, action, resourceKey].every((value) => value.length > 0));
    const scope = canonicalJson([clientId, actorId, action, resourceKey]);
    const hash = requestHash(options.input);
    return this.store.transaction(async (tx) => {
      const previous = await tx.getOperationForUpdate(scope, options.key, hash);
      if (previous) {
        if (previous.hash !== hash) throw new DomainError('CONFLICT', 409);
        return { result: structuredClone(previous.result), replayed: true };
      }
      const result = await options.work(tx);
      canonicalJson(result); // reject unsafe numbers/BigInt/unsupported values before commit
      await tx.saveOperation(scope, options.key, { hash, result: structuredClone(result) });
      return { result, replayed: false };
    });
  }
}
