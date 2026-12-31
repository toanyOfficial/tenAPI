import { fetchDistrictPolicy } from '../queries/customer-district-policy.js';
import { selectableItemIds } from '../queries/order-queries.js';
import { registeredClientCharges } from '../queries/registered-client-charges.js';
import { readOrderServicePrices } from '../queries/order-service-price-query.js';
import { validateRegularOrderProducts, calculateRegularOrderTransport } from './regular-order-validation.js';
import { calculateOrderAvailability } from './customer-order-availability.js';
import { calculatePickupFee, PICKUP_CHECKLIST_ID } from './customer-service-charges.js';
import { reconcileOrderServiceCharges } from './order-service-charges.js';
import { expect } from '../resources/input.js';

// Re-evaluate the catalog and fee policy after the order gate is locked.
export async function prepare(c, tx, actor, x, previous) {
  const admin = actor.scopes.includes('checkout:admin');
  const [date, time] = x.orderDateTime.split('T');
  const store = x.fulfillmentMethod === 'STORE_PICKUP';
  const [rows] = await c.query(
    'SELECT i.id,i.name,i.item_type itemType,i.price,EXISTS(SELECT 1 FROM dandorak_item_position p WHERE p.item_id=i.id AND p.category_id=9) vegan FROM dandorak_item i WHERE i.id IN (?) FOR SHARE',
    [x.items.map((t) => t.itemId)]
  );
  const items = new Map(rows.map((r) => [r.id, r]));
  expect(rows.length === x.items.length, 'INVALID_ITEM', 422);
  if (x.checklistIds.length) {
    const [checks] = await c.query('SELECT id FROM dandorak_checklist WHERE id IN (?) FOR SHARE', [
      x.checklistIds
    ]);
    expect(checks.length === x.checklistIds.length, 'INVALID_CHECKLIST', 422);
  }
  const products = x.items.filter((t) => items.get(t.itemId).itemType === 'PRODUCT');
  x.productCount = products.reduce((sum, t) => sum + t.quantity, 0);
  x.pickupRequired = x.checklistIds.includes(PICKUP_CHECKLIST_ID);
  expect(products.length || admin, 'PRODUCT_REQUIRED', 422);
  const policy = await registeredClientCharges(x.phone, tx);
  let old = {};
  try {
    old = JSON.parse(previous?.remarks) ?? {};
  } catch {}
  if (previous && x.pickupFeeWaived === undefined) x.pickupFeeWaived = old.pickupFeeWaived === true;
  const manual =
    admin &&
    (x.serviceChargeMode === 'MANUAL' || (old.serviceChargesManual && x.serviceChargeMode !== 'AUTO'));
  const preserve =
    admin &&
    previous &&
    (x.serviceChargeMode === 'PRESERVE' || (old.serviceChargesManual && x.serviceChargeMode === undefined));
  if (preserve) {
    const [stored] = await c.execute(
      'SELECT item_id itemId,menu_name menuName,quantity FROM dandorak_order_detail WHERE header_id=? AND item_id IN (91,119) ORDER BY id',
      [previous.id]
    );
    x.items = [...x.items.filter((t) => ![91, 119].includes(t.itemId)), ...stored];
    x.serviceChargeMode = old.serviceChargesManual ? 'MANUAL' : 'PRESERVE';
    x.deliveryFee = old.deliveryFee ?? 0;
    x.pickupFee = old.pickupFee ?? 0;
    x.pickupFeeWaived = old.pickupFeeWaived ?? false;
    return;
  }
  if (manual) {
    const stored = previous
      ? (
          await c.execute(
            'SELECT item_id,unit_price FROM dandorak_order_detail WHERE header_id=? AND item_id IN (91,119)',
            [previous.id]
          )
        )[0]
      : [];
    const saved = new Map(stored.map((t) => [t.item_id, t.unit_price]));
    x.deliveryFee = 0;
    x.pickupFee = 0;
    for (const t of x.items)
      if ([91, 119].includes(t.itemId))
        x[t.itemId === 91 ? 'pickupFee' : 'deliveryFee'] =
          (saved.get(t.itemId) ?? items.get(t.itemId).price) * t.quantity;
    return;
  }
  const availability = admin
    ? ((await fetchDistrictPolicy(x.province ?? '', x.district ?? '', tx)) ?? {})
    : await calculateOrderAvailability(
        { date, time, province: x.province ?? '', district: x.district ?? '' },
        'read_only',
        tx,
        true
      );
  if (!admin) {
    expect(
      !availability.closed && availability.minimumOrderAmount != null && availability.deliveryFee != null,
      'UNAVAILABLE',
      409
    );
    const allowed = new Set(await selectableItemIds(actor.subject));
    expect(
      products.length &&
        x.items.every(
          (t) => allowed.has(t.itemId) && ['PRODUCT', 'GOODS'].includes(items.get(t.itemId).itemType)
        ),
      'MENU_DENIED',
      403
    );
    for (const t of x.items) t.menuName = items.get(t.itemId).name;
    const lines = products.map((t) => ({
      ...t,
      itemType: 'PRODUCT',
      unitPrice: items.get(t.itemId).price,
      exemptFromMenuCount: !!items.get(t.itemId).vegan
    }));
    const validation = validateRegularOrderProducts(
      availability.minimumOrderAmount,
      lines,
      policy?.typeQuantityLimit ?? true,
      policy ? 'REGULAR' : 'CUSTOMER'
    );
    expect(!validation.message, 'ORDER_MINIMUM_OR_VARIETY', 422);
  }
  const { items: services, prices } = await readOrderServicePrices(tx);
  const service = (itemId, quantity) => ({
    itemId,
    quantity,
    menuName: services.find((i) => i.id === itemId).name
  });
  if (policy) {
    const t = calculateRegularOrderTransport({
      deliveryQty: store ? 0 : policy.deliveryQuantity,
      pickupQty: policy.pickupQuantity,
      pickupRequested: x.pickupRequired && !x.pickupFeeWaived,
      unitPrice: prices.delivery
    });
    x.serviceChargeMode = 'MANUAL';
    x.deliveryFee = t.totalQty * prices.delivery;
    x.pickupFee = 0;
    x.items = x.items.filter((i) => ![91, 119].includes(i.itemId));
    if (t.totalQty) x.items.push(service(119, t.totalQty));
  } else {
    expect(store || availability.deliveryFee != null, 'DISTRICT_REQUIRED', 422);
    x.serviceChargeMode = 'AUTO';
    x.deliveryFee = store ? 0 : availability.deliveryFee;
    const charges = {
      servicePrices: prices,
      deliveryFee: x.deliveryFee,
      pickupRequired: x.pickupRequired,
      pickupFeeWaived: x.pickupFeeWaived,
      pickupQuantity: x.productCount,
      productQuantity: x.productCount
    };
    x.pickupFee = calculatePickupFee(charges);
    if (previous) x.items = reconcileOrderServiceCharges(x.items, charges, service);
  }
}
