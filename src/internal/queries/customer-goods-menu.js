import { sql } from 'drizzle-orm';
import { parseIncludedItemIds } from './included-item-set.js';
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
async function fetchCustomerGoodsMenuItems() {
  const result = await db.execute(sql`
    select
      id,
      name,
      price
    from dandorak_item
    where item_type = 'GOODS'
      and id <> 91
      and id <> 119
    order by id asc
  `);
  return toRows(result)
    .map((row) => ({
      id: Number(row.id ?? 0),
      name: String(row.name ?? ''),
      price: Number(row.price ?? 0)
    }))
    .filter((item) => item.id > 0 && item.name.length > 0);
}
async function fetchCustomerIncludedItemSets() {
  const result = await db.execute(sql`
    select id, name, item_type as itemType, included_item_set as includedItemSet
    from dandorak_item
    order by id asc
  `);
  const rows = toRows(result);
  const nameById = new Map(rows.map((row) => [Number(row.id), String(row.name ?? '')]));
  return rows
    .filter((row) => String(row.itemType ?? '') === 'PRODUCT')
    .map((row) => ({
      itemId: Number(row.id),
      includedItems: parseIncludedItemIds(row.includedItemSet)
        .map((id) => ({ id, name: nameById.get(id) ?? '' }))
        .filter((item) => item.name.length > 0)
    }))
    .filter((itemSet) => itemSet.itemId > 0 && itemSet.includedItems.length > 0);
}

export { fetchCustomerGoodsMenuItems, fetchCustomerIncludedItemSets };
