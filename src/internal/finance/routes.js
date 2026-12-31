export const financeRoutes = [
  ['W089', 'finance', 'GET', '/v1/ledgers'],
  ['W090', 'finance', 'POST', '/v1/ledgers/order-search'],
  ['W091', 'finance', 'POST', '/v1/ledgers'],
  ['W092', 'finance', 'PATCH', '/v1/ledgers/{id}'],
  ['W093', 'finance', 'GET', '/v1/payment-groups'],
  ['W094', 'finance', 'GET', '/v1/mappings/candidates'],
  ['W095', 'finance', 'POST', '/v1/balances/{id}/allocations'],
  ['W096', 'finance', 'POST', '/v1/balances/{id}/closures'],
  ['W097', 'finance', 'POST', '/v1/mappings'],
  ['W098', 'finance', 'POST', '/v1/mappings/drafts'],
  ['W099', 'finance', 'POST', '/v1/mappings/completions'],
  ['W100', 'finance', 'POST', '/v1/mappings/previews'],
  ['W101', 'finance', 'POST', '/v1/mappings/applications'],
  ['W102', 'finance', 'POST', '/v1/payment-imports/preview'],
  ['W103', 'finance', 'POST', '/v1/payment-imports'],
  ['W104', 'finance', 'POST', '/v1/transfer-exports'],
  ['W105', 'finance', 'GET', '/v1/deposits'],
  ['W106', 'finance', 'GET', '/v1/deposits/{id}'],
  ['W107', 'finance', 'PATCH', '/v1/deposits/{id}'],
  ['W108', 'requester', 'POST', '/v1/deposits'],
  ['W109', 'finance', 'POST', '/v1/admin/recipients/search'],
  ['W110', 'finance', 'POST', '/v1/admin/recipients'],
  ['W111', 'finance', 'PUT', '/v1/admin/recipients/{id}'],
  ['W112', 'finance', 'DELETE', '/v1/admin/recipients/{id}'],
  ['W113', 'requester', 'POST', '/v1/recipients/search'],
  ['W114', 'requester', 'GET', '/v1/recipients/{id}'],
  ['W115', 'finance', 'GET', '/v1/admin/recipients/{id}'],
  ['W116', 'finance', 'GET', '/v1/banks'],
  ['W129', 'tax-export', 'POST', '/v1/tax-invoices/sources']
].map(([id, role, method, template]) => {
  const write = method !== 'GET' && !['W090', 'W100', 'W102', 'W109', 'W113', 'W129'].includes(id);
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
export const extras = ['transfer:all', 'balance:force'];
export function checkFinanceScopes(scopes) {
  const selected = financeRoutes.filter((r) => scopes.includes(r.scope));
  if (!selected.length && !scopes.some((s) => extras.includes(s))) return;
  const allowed = new Set(selected.map((r) => r.scope));
  if (allowed.has('W104:write')) allowed.add('transfer:all');
  if (allowed.has('W095:write')) allowed.add('balance:force');
  allowed.add('operation:read');
  if (selected.some((r) => r.role !== selected[0].role) || scopes.some((s) => !allowed.has(s)))
    throw Error('Dedicated finance credentials required');
}
