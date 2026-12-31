export const marketingRoutes = [
  ['GET', '/v1/businesses/identifiers'],
  ['PUT', '/v1/businesses/{id}/identifiers'],
  ['POST', '/v1/captures'],
  ['POST', '/v1/captures/{id}/parsing'],
  ['GET', '/v1/captures'],
  ['GET', '/v1/metrics'],
  ['POST', '/v1/collections']
].map(([method, template], index) => {
  const id = 'W' + (117 + index),
    write = method !== 'GET';
  return {
    id,
    role: 'marketing',
    method,
    template,
    write,
    scope: id + (write ? ':write' : ':read'),
    path: new RegExp('^' + template.replace('{id}', '([1-9][0-9]{0,14})') + '$')
  };
});
export const identifier = (v) =>
  (typeof v === 'string' || typeof v === 'number') && /^[1-9]\d{0,14}$/.test(v);
export function checkMarketingScopes(scopes, placeIds) {
  const selected = marketingRoutes.filter((r) => scopes.includes(r.scope));
  if (!selected.length) return;
  if (
    !Array.isArray(placeIds) ||
    !placeIds.length ||
    !placeIds.every(identifier) ||
    scopes.some((s) => s !== 'operation:read' && !selected.some((r) => r.scope === s))
  )
    throw Error('Dedicated marketing client and placeIds required');
}
