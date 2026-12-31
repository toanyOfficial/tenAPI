const PICKUP_CHECKLIST_ID = 3;
function validateServicePrices(prices) {
  if (
    !prices ||
    [prices.delivery, prices.pickup].some(
      (price) => !Number.isSafeInteger(price) || price <= 0 || price > 8388607
    )
  ) {
    throw Error('service_price_unavailable');
  }
  return prices;
}
function usesMinimumPickupTransport(input) {
  return (
    input.pickupRequired &&
    !input.pickupFeeWaived &&
    input.productQuantity * input.servicePrices.pickup < input.deliveryFee
  );
}
function calculateDeliveryServiceQuantity(input) {
  validateServicePrices(input.servicePrices);
  return input.deliveryFee <= 0
    ? 0
    : Math.ceil(input.deliveryFee / input.servicePrices.delivery) *
        (usesMinimumPickupTransport(input) ? 2 : 1);
}
function calculatePickupServiceQuantity(input) {
  validateServicePrices(input.servicePrices);
  return !input.pickupRequired || input.pickupFeeWaived || usesMinimumPickupTransport(input)
    ? 0
    : input.productQuantity;
}
function calculateServiceCharges(input) {
  const deliveryQuantity = calculateDeliveryServiceQuantity(input),
    pickupQuantity = calculatePickupServiceQuantity(input);
  const deliveryAmount = deliveryQuantity * input.servicePrices.delivery,
    pickupAmount = pickupQuantity * input.servicePrices.pickup;
  if (
    [deliveryQuantity, pickupQuantity].some((q) => !Number.isSafeInteger(q) || q < 0 || q > 32767) ||
    !Number.isSafeInteger(deliveryAmount + pickupAmount) ||
    deliveryAmount + pickupAmount > 2147483647
  ) {
    throw Error('invalid_service_charges');
  }
  return {
    deliveryQuantity,
    pickupQuantity,
    deliveryAmount,
    pickupAmount,
    total: deliveryAmount + pickupAmount
  };
}

export {
  PICKUP_CHECKLIST_ID,
  calculateDeliveryServiceQuantity,
  calculatePickupServiceQuantity,
  calculateServiceCharges,
  validateServicePrices
};
