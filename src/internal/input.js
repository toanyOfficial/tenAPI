export class InputError extends Error {
  constructor(status = 400) {
    super();
    this.status = status;
  }
}
export function requireValue(ok, status) {
  if (!ok) throw new InputError(status);
}
const fields = {
  1: 'purpose',
  4: 'province district',
  5: 'type',
  7: 'phone',
  8: 'phone categoryId',
  10: 'keyword',
  12: 'mode date limit offset sort search customerPhone customerOrderId',
  13: 'phone',
  14: 'limit offset sort',
  16: 'startDate endDate phone title dateKeyword',
  19: 'date',
  20: 'date',
  21: 'date',
  22: 'orderIds',
  23: 'startDate endDate axis itemTypes',
  24: 'month',
  26: 'startDate endDate',
  29: 'clientIds',
  30: 'startMonth endMonth limitPast',
  31: 'startMonth endMonth clientId axis',
  33: 'orderId group offset limit',
  35: 'itemIds',
  127: 'date',
  130: 'phone items deliveryFee pickupRequired fulfillmentMethod'
};
function day(v) {
  return (
    typeof v === 'string' &&
    /^(19|20)\d\d-\d\d-\d\d$/.test(v) &&
    Number.isFinite(Date.parse(v)) &&
    new Date(v).toISOString().slice(0, 10) === v
  );
}
const month = (v) => typeof v === 'string' && /^(19|20)\d\d-(0[1-9]|1[012])$/.test(v);
const int = (v, min = 1, max = 2147483647) => Number.isSafeInteger(v) && v >= min && v <= max;
export const phone = (v) => typeof v === 'string' && /^\d{8,11}$/.test(v);
export function validate(route, actor, pathId, raw) {
  const n = Number(route.id.slice(1));
  const input = {};
  const get = route.method === 'GET';
  const number = (v) => (get && typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : v);
  requireValue(raw && typeof raw === 'object' && !Array.isArray(raw));
  for (const [k, v] of Object.entries(raw)) {
    requireValue(k && fields[n]?.split(' ').includes(k));
    if (['orderIds', 'itemIds', 'clientIds'].includes(k)) {
      const ids = get ? v.split(',').map(number) : v;
      requireValue(Array.isArray(ids) && ids.length > 0 && ids.length <= 200 && ids.every((x) => int(x)));
      input[k] = [...new Set(ids)];
    } else if (
      [
        'categoryId',
        'orderId',
        'clientId',
        'customerOrderId',
        'limit',
        'limitPast',
        'offset',
        'deliveryFee'
      ].includes(k)
    ) {
      input[k] = number(v);
      requireValue(
        int(
          input[k],
          ['offset', 'deliveryFee'].includes(k) ? 0 : 1,
          { limit: 50, limitPast: 100, offset: 100000 }[k] ?? 2147483647
        )
      );
    } else {
      if (!['items', 'pickupRequired'].includes(k)) requireValue(typeof v === 'string' && v.length <= 128);
      input[k] = v;
    }
  }
  const p = input;
  if (pathId) {
    p.id = n === 18 ? pathId : Number(pathId);
    requireValue(n === 18 ? day(pathId) : int(p.id));
  }
  if (
    [1, 14, 127].includes(n) ||
    (route.role === 'order' && !actor.scopes.includes('order:all')) ||
    (route.role === 'regular' && !actor.scopes.includes('regular:all'))
  )
    requireValue(phone(actor.subject.replaceAll('-', '')), 403);
  if (n === 1) requireValue(['customer', 'manager', 'history'].includes(p.purpose));
  if (n === 4) requireValue(p.province?.trim() && p.district?.trim());
  if (n === 5) requireValue(['1', '2'].includes(p.type));
  if ([7, 8].includes(n) && p.phone !== undefined) requireValue(phone(p.phone.replaceAll('-', '')));
  if (n === 8) requireValue(p.categoryId);
  if (n === 12) {
    requireValue(['date', 'latest', 'history'].includes(p.mode));
    const allowed = {
      date: ['date'],
      latest: ['limit', 'offset'],
      history: ['offset', 'sort', 'search', 'customerPhone', 'customerOrderId']
    }[p.mode];
    requireValue(Object.keys(p).every((k) => k === 'mode' || allowed.includes(k)));
    if (p.customerPhone || p.customerOrderId) requireValue(actor.scopes.includes('order:all'), 403);
    requireValue(!p.sort || ['activity', 'order_date'].includes(p.sort));
  }
  if (n === 13) {
    requireValue(typeof p.phone === 'string' && /^[0-9 -]*$/.test(p.phone));
    const digits = p.phone.replace(/[^0-9]/g, '');
    requireValue(
      !digits || actor.scopes.includes('order:all') || actor.subject.replaceAll('-', '') === digits,
      403
    );
  }
  if (n === 14)
    requireValue(!p.sort || ['date_asc', 'date_desc', 'amount_asc', 'amount_desc'].includes(p.sort));
  if ([19, 20, 21, 127].includes(n) || p.mode === 'date') requireValue(day(p.date));
  if ([16, 23, 26].includes(n))
    requireValue(
      day(p.startDate) &&
        day(p.endDate) &&
        p.startDate <= p.endDate &&
        Date.parse(p.endDate) - Date.parse(p.startDate) <= 365 * 86400000
    );
  if (n === 22) requireValue(p.orderIds);
  if (n === 23) {
    requireValue(['day', 'dayType', 'dayItem', 'dayCategory', 'monthItem', 'monthCategory'].includes(p.axis));
    if (p.itemTypes !== undefined) {
      p.itemTypes = p.itemTypes === '' ? [] : p.itemTypes.split(',');
      requireValue(p.itemTypes.every((t) => ['PRODUCT', 'GOODS', 'SERVICE', 'OTHER'].includes(t)));
    }
  }
  if (n === 24) requireValue(month(p.month));
  if (n === 31 || (n === 30 && (p.startMonth !== undefined || p.endMonth !== undefined)))
    requireValue(month(p.startMonth) && month(p.endMonth) && p.startMonth <= p.endMonth && !p.limitPast);
  if (n === 31) requireValue(p.clientId && ['settlement', 'settlementItems'].includes(p.axis));
  if (n === 33) requireValue(p.orderId && ['same', 'different'].includes(p.group));
  if (n === 35) requireValue(p.itemIds);
  if (n === 130 && p.phone !== undefined)
    requireValue(actor.scopes.includes('order:all') && phone(p.phone), 403);
  if (n === 130 && Object.keys(p).length)
    requireValue(
      Array.isArray(p.items) &&
        p.items.length <= 100 &&
        p.items.every(
          (i) => i && int(i.itemId) && int(i.quantity, 1, 32767) && Object.keys(i).length === 2
        ) &&
        typeof p.pickupRequired === 'boolean' &&
        p.deliveryFee !== undefined &&
        ['STORE_PICKUP', 'DELIVERY'].includes(p.fulfillmentMethod)
    );
  return p;
}
