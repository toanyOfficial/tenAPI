import { DomainError, requireRule } from './errors';
import { ceilDivide, positiveInteger, unsignedInteger } from './integer';
export interface ChargeLine {
  itemId: '119' | '91'; quantity: string; unitPrice: string; amount: string;
}
export interface ChargePlan { lines: readonly ChargeLine[]; totalAmount: string }
export interface FeeItem { type: 'PRODUCT' | 'GOODS' | 'SERVICE' | 'OTHER'; quantity: string }
export interface StandardChargeInput {
  baseDeliveryFee: string;
  /** Loaded by the repository from dandorak_item 119 and 91. Never a hardcoded tariff. */
  deliveryUnitPrice: string; pickupUnitPrice: string;
  items: readonly FeeItem[]; pickupRequired: boolean; pickupFeeWaived: boolean;
}
export function validateChargePlan(plan: ChargePlan): ChargePlan {
  requireRule(plan.lines.length === 2 && new Set(plan.lines.map(line => line.itemId)).size === 2);
  let total = 0n;
  for (const line of plan.lines) {
    requireRule(line.itemId === '119' || line.itemId === '91');
    const amount = unsignedInteger(line.quantity) * unsignedInteger(line.unitPrice);
    requireRule(amount === unsignedInteger(line.amount));
    total += amount;
  }
  requireRule(total === unsignedInteger(plan.totalAmount));
  return structuredClone(plan);
}
export function calculateStandardCharges(input: StandardChargeInput): ChargePlan {
  const base = unsignedInteger(input.baseDeliveryFee);
  const deliveryPrice = positiveInteger(input.deliveryUnitPrice);
  const pickupPrice = unsignedInteger(input.pickupUnitPrice);
  requireRule(typeof input.pickupRequired === 'boolean' && typeof input.pickupFeeWaived === 'boolean');
  const count = input.items.reduce((sum, item) => {
    requireRule(['PRODUCT', 'GOODS', 'SERVICE', 'OTHER'].includes(item.type));
    const quantity = positiveInteger(item.quantity);
    return sum + (item.type === 'PRODUCT' ? quantity : 0n);
  }, 0n);
  let deliveryQuantity = ceilDivide(base, deliveryPrice);
  let pickupQuantity = 0n;
  if (input.pickupRequired && !input.pickupFeeWaived) {
    if (count * pickupPrice < base) deliveryQuantity *= 2n;
    else pickupQuantity = count;
  }
  const lines: ChargeLine[] = [
    { itemId: '119', quantity: deliveryQuantity.toString(), unitPrice: deliveryPrice.toString(),
      amount: (deliveryQuantity * deliveryPrice).toString() },
    { itemId: '91', quantity: pickupQuantity.toString(), unitPrice: pickupPrice.toString(),
      amount: (pickupQuantity * pickupPrice).toString() }
  ];
  return { lines, totalAmount: lines.reduce((sum, line) => sum + BigInt(line.amount), 0n).toString() };
}
export interface SavedCharges { feeBasis: string; plan: ChargePlan }
export type ChargeSelection =
  | { mode: 'AUTO'; recalculate: boolean }
  | { mode: 'PRESERVE' }
  | { mode: 'MANUAL'; plan: ChargePlan };
/** feeBasis must be derived by a trusted repository from all fee-affecting persisted inputs.
 * Contract pricing and STORE_PICKUP must supply their approved calculator; no fallback tariff.
 * isAdministrator comes from trusted local caller context, never a request body flag.
 */
export function selectServiceCharges(options: {
  selection: ChargeSelection; feeBasis: string; previous?: SavedCharges;
  isAdministrator: boolean; calculate: () => ChargePlan;
}): ChargePlan {
  requireRule(options.feeBasis.length > 0);
  const { selection, previous } = options;
  if (selection.mode === 'MANUAL') {
    if (!options.isAdministrator) throw new DomainError('FORBIDDEN', 403);
    return validateChargePlan(selection.plan);
  }
  const unchanged = previous?.feeBasis === options.feeBasis;
  if (selection.mode === 'PRESERVE') {
    if (!unchanged || !previous) throw new DomainError('CONFLICT', 409);
    return validateChargePlan(previous.plan);
  }
  if (unchanged && previous && !selection.recalculate) return validateChargePlan(previous.plan);
  return validateChargePlan(options.calculate());
}
