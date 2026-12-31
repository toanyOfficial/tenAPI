import { snapshot } from '../queries/context.js';
import { command } from './commands.js';
import { parseResource, expect } from './input.js';
import { searchVendors, fetchVendorDetail } from './issuer-reads.js';
import { office } from './office.js';
import { stock, statements } from './stock.js';

export function resourcesHandler(readPool, writePool) {
  return async (route, actor, path, raw, key) => {
    const input = parseResource(route, path, raw);
    if (route.write) {
      expect(typeof key === 'string' && /^[A-Za-z0-9_-]{16,128}$/.test(key), 'KEY_REQUIRED', 400);
      return command(writePool, actor, key, route.id, input, (c) =>
        (route.role === 'stock' ? stock : office)(statements(c), route.id, input)
      );
    }
    const data = await snapshot(readPool, async (c) => {
      if (route.id === 'W054') return searchVendors(input.keyword ?? '', input.limit);
      if (route.id === 'W055') return fetchVendorDetail(input.id);
      return stock(statements(c), route.id, input);
    });
    expect(data != null);
    return { status: 200, data };
  };
}
