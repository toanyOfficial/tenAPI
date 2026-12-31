export const pushRoutes = [
  [60, 'worker', 'POST', 'push/diagnostics'],
  [61, 'worker', 'POST', 'push/claims'],
  [62, 'worker', 'POST', 'push/expirations'],
  [63, 'worker', 'POST', 'push/claims/{id}/results'],
  [64, 'event', 'POST', 'push/events'],
  [65, 'customer', 'GET', 'me/subscription'],
  [66, 'customer', 'PUT', 'me/subscription'],
  [67, 'worker', 'POST', 'push/scheduled-runs'],
  [68, 'sms', 'POST', 'messages/audiences']
].map(([n, role, method, suffix]) => {
  const template = '/v1/' + suffix,
    id = 'W0' + n,
    write = ![60, 65, 68].includes(n);
  return {
    id,
    role,
    method,
    template,
    write,
    path: new RegExp('^' + template.replace('{id}', '([1-9][0-9]{0,15})') + '$'),
    scope: id + (write ? ':write' : ':read')
  };
});
export function checkScopes(scopes) {
  const selected = pushRoutes.filter((r) => scopes.includes(r.scope));
  if (!selected.length) {
    if (scopes.includes('subscription:admin')) throw Error('Missing subscription scope');
    return;
  }
  const allowed = new Set(['operation:read', ...selected.map((r) => r.scope)]);
  if (selected[0].role === 'customer') allowed.add('subscription:admin');
  if (scopes.some((s) => !allowed.has(s)) || selected.some((r) => r.role !== selected[0].role))
    throw Error('Dedicated push credentials required');
}
