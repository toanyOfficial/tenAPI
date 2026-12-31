// Adapted from dandorak_web e8514ac, lib/customer-service-charges.ts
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
function calculatePickupFee(input) {
  return calculatePickupServiceQuantity(input) * input.servicePrices.pickup;
}
export {
  PICKUP_CHECKLIST_ID,
  calculateDeliveryServiceQuantity,
  calculatePickupFee,
  calculatePickupServiceQuantity
};
