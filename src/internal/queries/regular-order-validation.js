const normalizedRegion = (value) => value.replace(/\s+/gu, '').trim();
const provinceAliases = (province) => {
  const normalized = normalizedRegion(province);
  return [normalized, normalized.replace(/특별시|광역시|특별자치시|특별자치도|자치도|도$/gu, '')].filter(
    Boolean
  );
};
const resolveRegularClientMinimumOrderAmount = (address, policies) => {
  const normalizedAddress = normalizedRegion(address);
  const candidates = policies
    .filter((policy) => normalizedAddress.includes(normalizedRegion(policy.district)))
    .sort((left, right) => {
      const leftProvinceMatch = provinceAliases(left.province).some((alias) =>
        normalizedAddress.includes(alias)
      );
      const rightProvinceMatch = provinceAliases(right.province).some((alias) =>
        normalizedAddress.includes(alias)
      );
      if (leftProvinceMatch !== rightProvinceMatch) return leftProvinceMatch ? -1 : 1;
      return normalizedRegion(right.district).length - normalizedRegion(left.district).length;
    });
  const amount = Number(candidates[0]?.minimum_order_amount);
  return Number.isFinite(amount) && amount > 0 ? amount : null;
};
const nonNegativeInteger = (value) => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) && parsed > 0 ? Math.trunc(parsed) : 0;
};
const calculateRegularOrderTransport = ({ deliveryQty, pickupQty, pickupRequested, unitPrice }) => {
  const normalizedDeliveryQty = nonNegativeInteger(deliveryQty);
  const normalizedPickupQty = pickupRequested ? nonNegativeInteger(pickupQty) : 0;
  const normalizedUnitPrice = Math.max(0, Number(unitPrice) || 0);
  return {
    deliveryQty: normalizedDeliveryQty,
    pickupQty: normalizedPickupQty,
    totalQty: normalizedDeliveryQty + normalizedPickupQty,
    deliveryFee: normalizedDeliveryQty * normalizedUnitPrice,
    pickupFee: normalizedPickupQty * normalizedUnitPrice
  };
};
function registeredClientServiceQuantities(client, pickupRequested, storePickup = false) {
  const transport = calculateRegularOrderTransport({
    deliveryQty: storePickup ? 0 : client.deliveryQuantity,
    pickupQty: client.pickupQuantity,
    pickupRequested,
    unitPrice: 0
  });
  return { delivery_quantity: transport.totalQty, pickup_quantity: 0 };
}

export {
  calculateRegularOrderTransport,
  registeredClientServiceQuantities,
  resolveRegularClientMinimumOrderAmount
};
