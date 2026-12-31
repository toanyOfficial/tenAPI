import { sql } from 'drizzle-orm';
import { normalizeRows } from './order-analysis/db-rows.js';
import { validateServicePrices } from './customer-service-charges.js';
import { QuoteWorkflowError } from './kakao-quote-contract.js';
import { db } from './context.js';

function orderServicePricesFromRows(rows) {
  try {
    const price = (id) => {
      const item = rows.find((row) => Number(row.id) === id);
      return item?.price == null ? NaN : Number(item.price);
    };
    return validateServicePrices({ delivery: price(119), pickup: price(91) });
  } catch {
    throw new QuoteWorkflowError('service_price_unavailable', 503);
  }
}
async function readOrderServicePrices(executor = db) {
  const rows = normalizeRows(
    await executor.execute(sql`select id,name,price from dandorak_item where id in (119,91)`)
  );
  const prices = orderServicePricesFromRows(rows);
  return {
    prices,
    items: rows.map((row) => ({ id: Number(row.id), name: String(row.name ?? ''), price: Number(row.price) }))
  };
}

export { orderServicePricesFromRows, readOrderServicePrices };
