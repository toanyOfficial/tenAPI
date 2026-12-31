import { sql } from 'drizzle-orm';
import { normalizeRows } from './order-analysis/db-rows.js';
import { db } from './context.js';

async function readClient(phone, executor = db) {
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 8) {
    return null;
  }
  const [client] = normalizeRows(
    await executor.execute(
      sql`select id,delivery_qty,pickup_qty,type_qty_limit_yn from dandorak_client where replace(replace(replace(replace(replace(phone,'-',''),' ',''),'.',''),'(',''),')','')=${digits} limit 1`
    )
  );
  return client ?? null;
}
async function registeredClientCharges(phone, executor = db) {
  const client = await readClient(phone, executor);
  return client
    ? {
        id: Number(client.id),
        deliveryQuantity: Number(client.delivery_qty ?? 0),
        pickupQuantity: Number(client.pickup_qty ?? 0),
        typeQuantityLimit: Number(client.type_qty_limit_yn ?? 1) !== 0
      }
    : null;
}

export { registeredClientCharges };
