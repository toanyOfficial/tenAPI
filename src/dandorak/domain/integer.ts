import { requireRule } from './errors';
/** Internal exact integer contract; DB-specific decimal mappings remain unapproved. */
export function unsignedInteger(value: string): bigint {
  requireRule(typeof value === 'string' && value.length <= 128 && /^(0|[1-9]\d*)$/.test(value));
  return BigInt(value);
}
export function positiveInteger(value: string): bigint {
  const result = unsignedInteger(value);
  requireRule(result > 0n);
  return result;
}
export function ceilDivide(value: bigint, divisor: bigint): bigint {
  requireRule(value >= 0n && divisor > 0n);
  return (value + divisor - 1n) / divisor;
}
