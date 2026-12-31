import { sql } from 'drizzle-orm';
import { normalizeRows } from './db-rows.js';
import { db } from '../context.js';

const fetchCategoryAndItems = async () => {
  const categorySampleSql = 'SELECT id, name FROM dandorak_category LIMIT 10';
  const categorySampleResult = await db.execute(sql.raw(categorySampleSql));
  const categoryRows = normalizeRows(categorySampleResult);
  const itemSql = `
    SELECT
      i.id AS item_id,
      i.name AS item_name,
      i.long_name AS item_long_name,
      i.main_dish AS item_main_dish,
      i.price AS item_price,
      (
        SELECT p.category_id
        FROM dandorak_item_position p
        WHERE p.item_id = i.id
        ORDER BY p.id ASC
        LIMIT 1
      ) AS category_id
    FROM dandorak_item i
  `;
  const itemResult = await db.execute(sql.raw(itemSql));
  const itemRows = normalizeRows(itemResult);
  const categoriesMap = new Map();
  categoryRows.forEach((row) => {
    const source = row;
    const categoryId = source.id == null ? null : Number(source.id);
    const categoryName = source.name == null ? null : String(source.name);
    if (categoryId != null && categoryName) {
      categoriesMap.set(categoryId, { id: categoryId, name: categoryName });
    }
  });
  const items = [];
  itemRows.forEach((row) => {
    const source = row;
    const categoryId = source.category_id == null ? null : Number(source.category_id);
    const categoryName = categoryId != null ? (categoriesMap.get(categoryId)?.name ?? null) : null;
    const itemId = Number(source.item_id);
    if (!Number.isFinite(itemId)) {
      return;
    }
    items.push({
      id: itemId,
      name: String(source.item_name ?? ''),
      longName: source.item_long_name == null ? null : String(source.item_long_name),
      mainDish: source.item_main_dish == null ? null : String(source.item_main_dish),
      price: source.item_price == null ? null : Number(source.item_price),
      categoryId,
      categoryName
    });
  });
  return { categories: [...categoriesMap.values()], items };
};
export { fetchCategoryAndItems };
