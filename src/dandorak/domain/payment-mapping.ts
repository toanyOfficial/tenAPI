import { requireRule } from './errors';
import { positiveInteger, unsignedInteger } from './integer';
export interface MappingSource {
  /** Opaque repository key, NOT a caller-supplied SQL table name. */
  key: string; availableAmount: string; isCancelled: boolean;
}
export interface MappingLink { quoteKey: string; paymentKey: string; amount: string }
export interface MappingReview {
  quoteTotal: string; paymentTotal: string; mappedAmount: string;
  receivableAmount: string; advanceAmount: string; balanced: boolean;
}
/** Validate an explicitly chosen whole group; no invented candidate matching or tolerance. */
export function reviewMappingGroup(quotes: readonly MappingSource[], payments: readonly MappingSource[],
  links: readonly MappingLink[]): MappingReview {
  requireRule(quotes.length > 0 && payments.length > 0 && links.length > 0);
  const index = (sources: readonly MappingSource[]): Map<string, bigint> => {
    requireRule(new Set(sources.map(s => s.key)).size === sources.length);
    return new Map(sources.map(source => {
      requireRule(Boolean(source.key) && source.isCancelled === false);
      return [source.key, unsignedInteger(source.availableAmount)];
    }));
  };
  const left = index(quotes); const right = index(payments);
  const usedLeft = new Map<string, bigint>(); const usedRight = new Map<string, bigint>();
  const seen = new Set<string>();
  let mapped = 0n;
  for (const link of links) {
    const pair = JSON.stringify([link.quoteKey, link.paymentKey]);
    requireRule(!seen.has(pair) && left.has(link.quoteKey) && right.has(link.paymentKey));
    seen.add(pair);
    const amount = positiveInteger(link.amount);
    const l = (usedLeft.get(link.quoteKey) ?? 0n) + amount;
    const r = (usedRight.get(link.paymentKey) ?? 0n) + amount;
    requireRule(l <= left.get(link.quoteKey)! && r <= right.get(link.paymentKey)!);
    usedLeft.set(link.quoteKey, l); usedRight.set(link.paymentKey, r); mapped += amount;
  }
  const quote = [...left.values()].reduce((sum, n) => sum + n, 0n);
  const payment = [...right.values()].reduce((sum, n) => sum + n, 0n);
  return { quoteTotal: quote.toString(), paymentTotal: payment.toString(), mappedAmount: mapped.toString(),
    receivableAmount: (quote > payment ? quote - payment : 0n).toString(),
    advanceAmount: (payment > quote ? payment - quote : 0n).toString(),
    balanced: quote === payment && mapped === quote };
}
/** Completion must use all group members and allocate the smaller side entirely. */
export function assertGroupCompletion(review: MappingReview): void {
  const quote = unsignedInteger(review.quoteTotal); const payment = unsignedInteger(review.paymentTotal);
  requireRule(unsignedInteger(review.mappedAmount) === (quote < payment ? quote : payment));
}
