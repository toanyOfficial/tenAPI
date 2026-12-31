// Adapted from dandorak_web e8514ac, lib/order-service-charges.ts
import {
  calculateDeliveryServiceQuantity,
  calculatePickupServiceQuantity
} from './customer-service-charges.js';
const PICKUP_ITEM_ID = 91;
function countsForPickup(itemId, itemType) {
  return itemId !== 119 && itemId !== PICKUP_ITEM_ID && itemType === 'PRODUCT';
}
function reconcileOrderServiceCharges(items, input, create) {
  const charge = { ...input, productQuantity: input.pickupQuantity };
  const result = items.filter((item) => item.itemId !== 119 && item.itemId !== PICKUP_ITEM_ID);
  for (const [id, quantity] of [
    [119, calculateDeliveryServiceQuantity(charge)],
    [PICKUP_ITEM_ID, calculatePickupServiceQuantity(charge)]
  ])
    if (quantity > 0) {
      result.push(create(id, quantity));
    }
  return result;
}
export { countsForPickup, reconcileOrderServiceCharges };
