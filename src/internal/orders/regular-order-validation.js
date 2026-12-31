// Adapted from dandorak_web e8514ac, lib/regular-order-validation.ts
const getAllowedMenuCountByAmount = (amount) =>
  [0, 500000, 1000000, 5000000].filter((v) => amount >= v).length || 1;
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
  const normalizedUnitPrice = Math.max(0, Number(unitPrice ?? 0) || 0);
  return {
    deliveryQty: normalizedDeliveryQty,
    pickupQty: normalizedPickupQty,
    totalQty: normalizedDeliveryQty + normalizedPickupQty,
    deliveryFee: normalizedDeliveryQty * normalizedUnitPrice,
    pickupFee: normalizedPickupQty * normalizedUnitPrice
  };
};
const won = (amount) => `${amount.toLocaleString('ko-KR')}원`;
const validateRegularOrderProducts = (
  minimumOrderAmount,
  lines,
  typeQtyLimitYn = true,
  authority = 'REGULAR'
) => {
  const orderMenuTypes = new Set(['PRODUCT', 'OTHER']);
  const orderMenus = lines.filter((line) =>
    authority === 'CUSTOMER'
      ? line.itemType.toUpperCase() === 'PRODUCT'
      : orderMenuTypes.has(line.itemType.toUpperCase())
  );
  const productAmount = orderMenus.reduce(
    (sum, line) => sum + Number(line.quantity) * Number(line.unitPrice),
    0
  );
  const productMenuCount = new Set(
    orderMenus.filter((line) => !line.exemptFromMenuCount).map((line) => line.itemId)
  ).size;
  const minimum = Number(minimumOrderAmount ?? 0);
  if ((!Number.isFinite(minimum) || minimum <= 0) && authority !== 'CUSTOMER') {
    return { productAmount, productMenuCount, maximumMenuCount: null, errors: [], message: null };
  }
  const maximumMenuCount =
    authority === 'CUSTOMER'
      ? getAllowedMenuCountByAmount(productAmount)
      : authority === 'ADMIN'
        ? null
        : typeQtyLimitYn
          ? productAmount < minimum * 2
            ? 1
            : productAmount < minimum * 5
              ? 2
              : 3
          : null;
  const errors = [];
  if (productAmount < minimum) {
    errors.push(
      `최소 주문금액은 ${won(minimum)} 입니다. 소량 주문은 관리자에게 직접 문의 해주세요. (현재 주문 메뉴 금액: ${won(productAmount)})`
    );
  }
  if (maximumMenuCount != null && productMenuCount > maximumMenuCount) {
    errors.push(
      authority === 'CUSTOMER'
        ? `현재 주문금액은 메뉴 ${maximumMenuCount}종까지 선택할 수 있습니다.`
        : maximumMenuCount === 1
          ? `${won(minimum * 2)} 까지는 1가지 메뉴로 통일 부탁드립니다.`
          : maximumMenuCount === 2
            ? `${won(minimum * 5)} 까지는 2가지 메뉴로 통일 부탁드립니다.`
            : '최대 3가지 메뉴로 통일 부탁드립니다.'
    );
  }
  const criteria = [
    '전체 메뉴 기준',
    `- ${won(minimum)} 이상 ~ ${won(minimum * 2)} 미만: 1가지 메뉴`,
    `- ${won(minimum * 2)} 이상 ~ ${won(minimum * 5)} 미만: 2가지 메뉴`,
    `- ${won(minimum * 5)} 이상: 최대 3가지 메뉴`
  ].join('\n');
  return {
    productAmount,
    productMenuCount,
    maximumMenuCount,
    errors,
    message: errors.length
      ? `${errors.join('\n')}${
          typeQtyLimitYn && authority === 'REGULAR'
            ? `

${criteria}`
            : ''
        }`
      : null
  };
};
export {
  calculateRegularOrderTransport,
  resolveRegularClientMinimumOrderAmount,
  validateRegularOrderProducts
};
