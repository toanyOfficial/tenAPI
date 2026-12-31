export const orderRoutes = [
  ['W069', 'order', 'POST', '/v1/availability/evaluations'],
  ['W070', 'audit', 'PATCH', '/v1/audits/{id}'],
  ['W071', 'staff', 'PATCH', '/v1/orders/alerts/{id}'],
  ['W072', 'staff', 'PATCH', '/v1/orders/{id}/coordinates'],
  ['W073', 'staff', 'PATCH', '/v1/orders/{id}/assignment'],
  ['W074', 'staff', 'PATCH', '/v1/orders/{id}/delivery'],
  ['W075', 'finance', 'PATCH', '/v1/orders/{id}/office-payment'],
  ['W076', 'staff', 'POST', '/v1/orders/{id}/prints'],
  ['W077', 'staff', 'PUT', '/v1/orders/{id}/cancellation'],
  ['W078', 'order', 'POST', '/v1/orders'],
  ['W079', 'order', 'PATCH', '/v1/orders/{id}'],
  ['W080', 'regular', 'POST', '/v1/regular/orders'],
  ['W081', 'staff', 'POST', '/v1/orders/{id}/quotes'],
  ['W082', 'staff', 'PUT', '/v1/quotes/{id}'],
  ['W083', 'finance', 'GET', '/v1/payment-requests'],
  ['W084', 'finance', 'GET', '/v1/payment-requests/{id}'],
  ['W085', 'finance', 'POST', '/v1/orders/{id}/payment-requests'],
  ['W086', 'finance', 'DELETE', '/v1/payment-requests/{id}'],
  ['W087', 'finance', 'PATCH', '/v1/payment-requests/{id}/completion'],
  ['W088', 'finance', 'PATCH', '/v1/payment-requests/{id}/tax'],
  ['W126', 'payment-batch', 'POST', '/v1/payment-requests/onsite-completions'],
  ['W128', 'admin', 'DELETE', '/v1/quotes/{id}']
].map(([id, role, method, template]) => {
  const write = method !== 'GET';
  return {
    id,
    role,
    method,
    template,
    write,
    scope: id + (write ? ':write' : ':read'),
    path: new RegExp('^' + template.replace('{id}', '([1-9][0-9]{0,14})') + '$')
  };
});
export const modifiers = [
  'checkout:admin',
  'contract:manager',
  'contract:admin',
  'payment:sensitive',
  'order:version'
];
export function checkOrderScopes(scopes) {
  const selected = orderRoutes.filter((r) => scopes.includes(r.scope));
  const role = selected[0]?.role;
  const allowed = new Set(selected.map((r) => r.scope));
  allowed.add('operation:read');
  if (role === 'finance' && !selected[0].write) allowed.add('payment:sensitive');
  if (role === 'order' && selected[0].write) allowed.add('checkout:admin');
  if (role === 'regular') {
    allowed.add('contract:manager');
    allowed.add('contract:admin');
  }
  if (scopes.includes('order:version') && scopes.includes('W015:read') && !selected.length) {
    if (scopes.every((s) => ['W015:read', 'order:version'].includes(s))) return;
  }
  if (!selected.length && !scopes.some((s) => modifiers.includes(s))) return;
  if (selected.some((r) => r.role !== role) || scopes.some((s) => !allowed.has(s)))
    throw Error('Dedicated order credentials required');
}
