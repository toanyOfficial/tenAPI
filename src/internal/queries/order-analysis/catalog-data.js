import { sql } from 'drizzle-orm';
import { consultationIncludedItemIds } from '../consultation-inclusions.js';
import { normalizeRows } from './db-rows.js';
import { db } from '../context.js';

async function readCurrentMenu(executor = db, options) {
  if (options && !options.itemIds.length) return [];
  const filter = options
    ? sql`where i.id in (${sql.join(
        options.itemIds.map((id) => sql`${id}`),
        sql`, `
      )})`
    : sql``;
  const rows = normalizeRows(
    await executor.execute(sql`
    SELECT i.id, i.name, i.long_name, i.main_dish, i.price, i.item_type, i.included_item_set, c.id AS category_id, c.name AS category_name,
      a.name_item_client AS alias
    FROM dandorak_item i
    INNER JOIN dandorak_item_position p ON p.item_id = i.id
    INNER JOIN dandorak_category c ON c.id = p.category_id
    LEFT JOIN dandorak_item_client a ON a.id_item_dandorak = i.id
    ${filter}
    ORDER BY i.id, c.id, a.id
    
  `)
  );
  const items = new Map();
  for (const r of rows) {
    const id = Number(r.id);
    const item = items.get(id) ?? {
      id,
      name: String(r.name ?? ''),
      long_name: String(r.long_name ?? ''),
      composition: String(r.main_dish ?? ''),
      item_type: r.item_type == null ? null : String(r.item_type),
      included_item_ids: consultationIncludedItemIds(r.included_item_set),
      price: r.price == null ? Number.NaN : Number(r.price),
      categories: [],
      aliases: []
    };
    const categoryId = Number(r.category_id);
    if (!item.categories.some((c) => c.id === categoryId))
      item.categories.push({ id: categoryId, name: String(r.category_name ?? '') });
    if (r.alias && !item.aliases.includes(String(r.alias))) item.aliases.push(String(r.alias));
    items.set(id, item);
  }
  const result = [...items.values()];
  if (!options || result.length) validateCatalog(result);
  if (result.some((i) => !Number.isSafeInteger(i.price))) throw new Error('MENU_PRICE_INVALID');
  return result;
}
function validateCatalog(items) {
  if (!Array.isArray(items) || !items.length) throw new Error('MENU_DATA_EMPTY');
  const ids = new Set();
  for (const i of items) {
    if (
      !Number.isSafeInteger(i.id) ||
      i.id <= 0 ||
      ids.has(i.id) ||
      typeof i.name !== 'string' ||
      !i.name.trim() ||
      typeof i.long_name !== 'string' ||
      typeof i.composition !== 'string' ||
      !Array.isArray(i.categories) ||
      !i.categories.length ||
      i.categories.some((c) => !Number.isSafeInteger(c.id) || c.id <= 0 || typeof c.name !== 'string') ||
      !Array.isArray(i.aliases) ||
      i.aliases.some((a) => typeof a !== 'string')
    )
      throw new Error('MENU_DATA_INVALID');
    ids.add(i.id);
  }
}

export { readCurrentMenu, validateCatalog };
