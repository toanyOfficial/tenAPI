import { createApi } from '../src/api.js';
import { once } from 'node:events';

export async function client(t, pool) {
  const server = createApi(pool, { menuToken: 'menu', healthToken: 'health' });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  return async (input, token = input === undefined ? 'health' : 'menu', type = 'application/json') => {
    const health = input === undefined;
    const url = 'http://127.0.0.1:' + server.address().port + (health ? '/health/db' : '/v1/menu/query');
    const res = await fetch(url, {
      method: health ? 'GET' : 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': type },
      body: typeof input === 'string' ? input : JSON.stringify(input)
    });
    return { status: res.status, headers: res.headers, body: await res.json() };
  };
}
