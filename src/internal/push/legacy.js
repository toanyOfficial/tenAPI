import { requireValue } from '../input.js';
import { snapshot } from '../queries/context.js';
import { withDetails } from './audiences.js';

export const legacyAudience = {
  id: 'W124',
  role: 'sms',
  method: 'POST',
  template: '/v1/messages/legacy-audiences',
  path: /^\/v1\/messages\/legacy-audiences$/,
  scope: 'W124:read',
  write: false
};

// DB222 uses the stored DATETIME calendar day, including cancelled orders.
// The Python scheduler owns "tomorrow", test phone replacement and delivery.
export function legacyHandler(pool) {
  return async (_route, _actor, _path, raw) => {
    requireValue(
      raw &&
        typeof raw === 'object' &&
        !Array.isArray(raw) &&
        Object.keys(raw).length === 2 &&
        typeof raw.testMode === 'boolean'
    );
    const { storedDate, testMode } = raw;
    requireValue(
      typeof storedDate === 'string' &&
        /^[1-9]\d{3}-\d\d-\d\d$/.test(storedDate) &&
        Number.isFinite(Date.parse(storedDate)) &&
        new Date(storedDate).toISOString().startsWith(storedDate)
    );
    const data = await snapshot(pool, async (c) => {
      const [headers] = await c.execute(
        `SELECT id, phone, address, order_date, title FROM dandorak_order_header
         WHERE DATE_FORMAT(order_date,'%Y%m%d') = ?${testMode ? ' ORDER BY id DESC LIMIT 1' : ''}`,
        [storedDate.replaceAll('-', '')]
      );
      return withDetails(c, headers);
    });
    return { status: 200, data };
  };
}
