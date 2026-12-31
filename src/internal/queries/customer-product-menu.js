import { sql } from 'drizzle-orm';
import { db } from './context.js';

const toRows = (result) => {
  if (Array.isArray(result)) {
    const first = result[0];
    if (Array.isArray(first)) return first;
    return result;
  }
  const withRows = result;
  return Array.isArray(withRows.rows) ? withRows.rows : [];
};
async function fetchCustomerProductMenuCategories() {
  const result = await db.execute(sql`
    select
      c.id as categoryId,
      c.name as categoryName,
      p.seq as seq,
      i.id as itemId,
      i.name as itemName,
      i.long_name as longName,
      i.main_dish as mainDish,
      i.price as price
    from dandorak_category c
    inner join dandorak_item_position p on p.category_id = c.id
    inner join dandorak_item i on i.id = p.item_id
    where i.item_type = 'PRODUCT'
      and i.id <> 91
      and i.id <> 119
    order by c.id asc, p.seq asc, i.id asc
  `);
  const categoryMap = new Map();
  for (const row of toRows(result)) {
    const categoryId = Number(row.categoryId ?? 0);
    const itemId = Number(row.itemId ?? 0);
    const price = Number(row.price ?? 0);
    if (!categoryId || !itemId) continue;
    const item = {
      id: itemId,
      name: String(row.itemName ?? ''),
      longName: String(row.longName ?? ''),
      mainDish: String(row.mainDish ?? ''),
      price,
      categoryId,
      seq: Number(row.seq ?? 0)
    };
    const existing = categoryMap.get(categoryId);
    if (existing) {
      existing.items.push(item);
      existing.minPrice = Math.min(existing.minPrice, price);
      existing.maxPrice = Math.max(existing.maxPrice, price);
    } else {
      categoryMap.set(categoryId, {
        id: categoryId,
        name: String(row.categoryName ?? ''),
        minPrice: price,
        maxPrice: price,
        items: [item]
      });
    }
  }
  return Array.from(categoryMap.values()).filter((category) => category.items.length > 0);
}

export { fetchCustomerProductMenuCategories };
