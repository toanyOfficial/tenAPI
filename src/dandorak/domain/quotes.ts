import { DomainError, requireRule } from './errors';
import { positiveInteger, unsignedInteger } from './integer';
export interface IntegerQuoteLine {
  quantity: string;
  unitPrice: string;
}
/** Exact whole-won, whole-quantity subset. Fractional units/tax rules await the DB contract. */
export function calculateIntegerQuote(
  lines: readonly IntegerQuoteLine[],
  discountAmount: string
): {
  lineAmounts: string[];
  totalAmount: string;
  discountAmount: string;
  finalAmount: string;
} {
  requireRule(lines.length > 0);
  const amounts = lines.map(
    (line) => positiveInteger(line.quantity) * unsignedInteger(line.unitPrice)
  );
  const total = amounts.reduce((sum, amount) => sum + amount, 0n);
  const discount = unsignedInteger(discountAmount);
  // The workbook does not say whether over-discounts should be allowed or clamped.
  if (discount > total) throw new DomainError('BUSINESS_VALIDATION', 422);
  return {
    lineAmounts: amounts.map(String),
    totalAmount: total.toString(),
    discountAmount: discount.toString(),
    finalAmount: (total - discount).toString(),
  };
}
export interface ExistingQuote {
  id: string;
  isEdited: boolean;
  isSplit: boolean;
}
/** Only the existing unedited, unsplit base quote may be synchronized by an order edit. */
export function quoteSynchronizationTargets(quotes: readonly ExistingQuote[]): {
  synchronizeIds: string[];
  preserveIds: string[];
} {
  requireRule(new Set(quotes.map((quote) => quote.id)).size === quotes.length);
  return {
    synchronizeIds: quotes.filter((q) => !q.isEdited && !q.isSplit).map((q) => q.id),
    preserveIds: quotes.filter((q) => q.isEdited || q.isSplit).map((q) => q.id),
  };
}
