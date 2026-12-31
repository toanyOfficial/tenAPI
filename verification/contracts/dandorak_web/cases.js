const range = { startDate: '2026-11-01', endDate: '2026-11-02' };
const months = { startMonth: '2026-11', endMonth: '2026-11' };
const date = { date: range.startDate };
export const subject = '01000000000';
export const inputs = {
  1: { purpose: 'customer' },
  4: { province: '서울', district: '중구' },
  5: { type: '1' },
  8: { categoryId: 1 },
  10: { keyword: 'test' },
  12: { mode: 'date', ...date },
  13: { phone: subject },
  14: { limit: 5 },
  16: range,
  19: date,
  20: date,
  21: date,
  22: { orderIds: [1] },
  23: { ...range, axis: 'day' },
  24: { month: '2026-11' },
  26: range,
  29: { clientIds: [1] },
  30: months,
  31: { ...months, axis: 'settlementItems', clientId: 1 },
  33: { group: 'same', orderId: 1 },
  35: { itemIds: [1] },
  127: date,
  130: {
    items: [{ itemId: 1, quantity: 2 }],
    deliveryFee: 500,
    pickupRequired: true,
    fulfillmentMethod: 'DELIVERY'
  }
};
export function example(route, input = inputs[Number(route.id.slice(1))] ?? {}) {
  const path = route.template.replace('{id}', route.id === 'W018' ? date.date : '1');
  const params = new URLSearchParams(input);
  return route.method === 'GET'
    ? { url: path + (params.size ? '?' + params : ''), body: '' }
    : { url: path, body: JSON.stringify(input) };
}

import { createHash, createHmac, randomUUID } from 'node:crypto';
export function signed(account, route, input, owner = subject) {
  const { url, body } = example(route, input);
  const stamp = String(Date.now()),
    nonce = randomUUID(),
    tenant = account.tenant;
  const fields = [
    'tenapi-internal',
    account.service,
    tenant,
    owner,
    route.method,
    url,
    stamp,
    nonce,
    route.role
  ];
  if (body) fields.push(createHash('sha256').update(body).digest('hex'));
  const signature = createHmac('sha256', Buffer.from(account.signingKey, 'hex'))
    .update(fields.join('\n'))
    .digest('hex');
  return {
    url,
    init: {
      method: route.method,
      body: body || undefined,
      headers: {
        'content-type': 'application/json',
        authorization: 'Bearer ' + account.token,
        'x-role': route.role,
        'x-subject': owner,
        'x-service': account.service,
        'x-tenant': tenant,
        'x-timestamp': stamp,
        'x-signature': signature,
        'x-nonce': nonce
      },
      signal: AbortSignal.timeout(10000)
    }
  };
}
