import { DomainError, requireRule } from './errors';
/** Existing DECIMAL columns are read as strings. Never parse them with parseFloat. */
export function decimalUnits(value: string, scale: number): bigint {
  requireRule(Number.isInteger(scale) && scale >= 0 && scale <= 18);
  requireRule(typeof value === 'string' && value.length <= 128 && /^-?(0|[1-9]\d*)(\.\d+)?$/.test(value));
  const negative = value.startsWith('-');
  const [whole = '0', fraction = ''] = (negative ? value.slice(1) : value).split('.');
  requireRule(fraction.length <= scale);
  const units = BigInt(whole) * (10n ** BigInt(scale)) + BigInt(fraction.padEnd(scale, '0') || '0');
  return negative ? -units : units;
}
/** Currency rules require whole KRW. Existing fractional amounts need an explicit business decision. */
export function wholeWonFromDecimal(value: string): string {
  const units = decimalUnits(value, 2);
  if (units % 100n !== 0n) throw new DomainError('CONTRACT_UNRESOLVED', 503);
  return (units / 100n).toString();
}
