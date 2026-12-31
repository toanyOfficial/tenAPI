// Adapted from dandorak_web e8514ac, lib/order-line-pricing.ts
function orderLineUnitPrice(current, stored, replace = false) {
  if (!replace && stored === null) throw Error('existing_item_price_unavailable');
  const price = !replace && stored !== void 0 ? stored : current;
  if (typeof price !== 'number' || !Number.isSafeInteger(price) || price < 0 || price > 8388607)
    throw Error('item_price_unavailable');
  return price;
}
const orderLineAmount = (quantity, price) => {
  const amount = quantity * price;
  if (!Number.isSafeInteger(amount) || amount < 0 || amount > 2147483647) throw Error('amount_out_of_range');
  return amount;
};
export { orderLineAmount, orderLineUnitPrice };
