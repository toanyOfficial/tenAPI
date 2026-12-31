const PICKUP_ITEM_ID = 91;
function countsForPickup(itemId, itemType) {
  return itemId !== 119 && itemId !== PICKUP_ITEM_ID && itemType === 'PRODUCT';
}

export { PICKUP_ITEM_ID, countsForPickup };
