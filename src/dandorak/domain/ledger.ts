import { requireRule } from './errors';
function signedInteger(value: string): bigint {
  requireRule(value.length <= 128 && /^-?(0|[1-9]\d*)$/.test(value));
  return BigInt(value);
}
export interface LedgerChange { id: string; orderAmount: string; paymentAmount: string; adjustmentAmount: string }
/** Supplied schema: previous_balance + order_amount - payment_amount + adjustment_amount.
 * The repository must lock the ledger key and supply the approved chronological ordering.
 * This does not invent ledger-key normalization or a historical ordering policy.
 */
export function recalculateLedger(openingBalance: string, orderedChanges: readonly LedgerChange[]): {
  rows: Array<LedgerChange & { previousBalance: string; currentBalance: string }>; closingBalance: string;
} {
  requireRule(new Set(orderedChanges.map(row => row.id)).size === orderedChanges.length);
  let balance = signedInteger(openingBalance);
  const rows = orderedChanges.map(row => {
    requireRule(row.id.length > 0);
    const previousBalance = balance.toString();
    balance += signedInteger(row.orderAmount) - signedInteger(row.paymentAmount) + signedInteger(row.adjustmentAmount);
    return { ...row, previousBalance, currentBalance: balance.toString() };
  });
  return { rows, closingBalance: balance.toString() };
}
