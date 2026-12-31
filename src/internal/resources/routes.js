export const resources = [
  ['W036', 'stock', 'GET', '/v1/conversions'],
  ['W037', 'stock', 'POST', '/v1/conversions'],
  ['W038', 'stock', 'PATCH', '/v1/conversions/{id}'],
  ['W039', 'stock', 'DELETE', '/v1/conversions/{id}'],
  ['W040', 'stock', 'GET', '/v1/ingredients'],
  ['W041', 'stock', 'POST', '/v1/ingredients'],
  ['W042', 'stock', 'PATCH', '/v1/ingredients/{id}'],
  ['W043', 'stock', 'DELETE', '/v1/ingredients/{id}'],
  ['W044', 'stock', 'GET', '/v1/ingredients/{id}/prices'],
  ['W045', 'stock', 'POST', '/v1/ingredients/{id}/prices'],
  ['W046', 'stock', 'GET', '/v1/recipes'],
  ['W047', 'stock', 'POST', '/v1/recipes'],
  ['W048', 'stock', 'PATCH', '/v1/recipes/{id}'],
  ['W049', 'stock', 'POST', '/v1/recipes/{id}/items'],
  ['W050', 'stock', 'PATCH', '/v1/recipe-items/{id}'],
  ['W051', 'stock', 'DELETE', '/v1/recipe-items/{id}'],
  ['W052', 'stock', 'GET', '/v1/recipes/{id}/cost'],
  ['W053', 'admin', 'PUT', '/v1/schedules/{date}/employees/{id}/role'],
  ['W054', 'finance', 'GET', '/v1/issuers'],
  ['W055', 'finance', 'GET', '/v1/issuers/{id}'],
  ['W056', 'finance', 'POST', '/v1/issuers/{id}/keywords'],
  ['W057', 'finance', 'DELETE', '/v1/issuer-keywords/{id}'],
  ['W058', 'finance', 'PATCH', '/v1/issuers/{id}'],
  ['W059', 'finance', 'POST', '/v1/issuers']
].map(([id, role, method, template]) => ({
  id,
  role,
  method,
  template,
  write: method !== 'GET',
  scope: id + (method === 'GET' ? ':read' : ':write'),
  path: new RegExp(
    '^' + template.replace('{date}', '([0-9-]{10})').replace('{id}', '([1-9][0-9]{0,9})') + '$'
  )
}));
