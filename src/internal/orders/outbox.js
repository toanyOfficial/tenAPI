import { pushRoutes } from '../push/routes.js';
import { pushHandler } from '../push/index.js';
const route = pushRoutes.find((r) => r.id === 'W064');

// Only committed rows are visible. A crash after enqueue replays the same W064 receipt.
// The reserved service name cannot be used by HTTP clients.
export async function deliverNext(orders, enqueue, tenant) {
  const [[event]] = await orders.query(
    'SELECT id,event_type,reference_id,attributes FROM tenapi_order_events WHERE processed_at IS NULL ORDER BY id LIMIT 1'
  );
  if (!event) return false;
  const actor = { tenant, subject: 'outbox', service: 'internal.orders' };
  const body = { event: event.event_type, referenceId: event.reference_id, ...event.attributes };
  const key = 'order_event_key_' + event.id;
  const result = await enqueue(route, actor, route.template, body, key);
  if (
    result.status !== 200 ||
    result.data.some((r) => !r.created && !['DUPLICATE', 'RULE_DISABLED_OR_MISSING'].includes(r.reason))
  )
    throw Error('Event requires reconciliation');
  await orders.execute(
    'UPDATE tenapi_order_events SET processed_at=UTC_TIMESTAMP() WHERE id=? AND processed_at IS NULL',
    [event.id]
  );
  return true;
}

export function startRelay(orders, push, tenant) {
  if (!orders || !push || !tenant) throw Error('Missing event pools or tenant');
  const enqueue = pushHandler(push);
  let stopped = false,
    timer,
    active;
  async function loop() {
    let delay = 1000;
    try {
      if (await deliverNext(orders, enqueue, tenant)) delay = 25;
    } catch {
      console.error('Order notification pending reconciliation');
      delay = 30000;
    }
    if (!stopped)
      timer = setTimeout(() => {
        active = loop();
      }, delay);
  }
  active = loop();
  return () => {
    stopped = true;
    clearTimeout(timer);
    return active;
  };
}
