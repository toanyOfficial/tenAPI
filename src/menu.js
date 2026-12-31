const validId = n => Number.isInteger(n) && n > 0 && n <= 2147483647;
const price = n => Math.min(100000, Math.max(9000, Math.round(n)));
const fields = new Set(['imageIds', 'categories', 'minPrice', 'maxPrice', 'sort']);

export function normalize(input) {
  if (!input || typeof input !== 'object' || Object.keys(input).some(k => !fields.has(k))) return null;
  const { imageIds, categories = [], minPrice = 9000, maxPrice = 50000, sort = 'category' } = input;
  if (!Array.isArray(imageIds) || !imageIds.every(validId) ||
      !Array.isArray(categories) || !categories.every(n => validId(n) && n <= 9) ||
      !Number.isFinite(minPrice) || !Number.isFinite(maxPrice) ||
      !['category', 'price_asc', 'price_desc'].includes(sort)) return null;
  const low = price(minPrice), high = price(maxPrice);
  return {
    imageIds: [...new Set(imageIds)],
    filters: {
      categories: [...new Set(categories)], sort,
      minPrice: Math.min(low, high), maxPrice: Math.max(low, high)
    }
  };
}

function componentIds(value) {
  if (typeof value === 'string') {
    try { value = JSON.parse(value); } catch { return []; }
  }
  const ids = new Set();
  if (Array.isArray(value)) {
    for (const part of value) {
      const raw = part && typeof part === 'object' ? part.id : part;
      const id = typeof raw === 'string' ? Number(raw) : raw;
      if (validId(id)) ids.add(id);
    }
  }
  return [...ids];
}

// A single JSON parameter keeps statement shapes stable even for large ID lists.
const idsTable = "JSON_TABLE(?, '$[*]' COLUMNS(id INT PATH '$')) AS ids";
const categorySql = `
  SELECT c.id, c.name, c.remark, MIN(i.price) AS minPrice, MAX(i.price) AS maxPrice
  FROM dandorak_category c
  LEFT JOIN dandorak_item_position ip ON ip.category_id = c.id
  LEFT JOIN dandorak_item i ON i.id = ip.item_id AND i.price >= 0
    AND i.id IN (SELECT ids.id FROM ${idsTable})
  WHERE c.id BETWEEN 1 AND 9
  GROUP BY c.id, c.name, c.remark ORDER BY c.id`;

const itemSql = `
  SELECT i.id, c.id AS categoryId, i.name AS shortName, i.long_name AS longName,
         i.main_dish AS mainDish, i.price, i.included_item_set AS parts
  FROM dandorak_item_position ip
  JOIN dandorak_category c ON c.id = ip.category_id
  JOIN dandorak_item i ON i.id = ip.item_id
  JOIN ${idsTable} ON ids.id = i.id
  WHERE c.id BETWEEN 1 AND 9 AND i.price BETWEEN ? AND ?`;

function orderBy(categories, sort) {
  const minima = new Map(categories.map(c => [c.id, c.minPrice]));
  const rank = id => id === 7 ? -1 : id === 9 ? 1 : 0;
  const grouped = sort === 'category';
  const direction = sort === 'price_desc' ? -1 : 1;
  return (a, b) =>
    (grouped && rank(a.categoryId) - rank(b.categoryId)) ||
    direction * (minima.get(a.categoryId) - minima.get(b.categoryId)) ||
    a.categoryId - b.categoryId ||
    (!grouped && direction * (a.price - b.price)) ||
    a.id - b.id;
}

export async function queryMenu(db, { imageIds, filters }) {
  const images = JSON.stringify(imageIds);
  const [categories] = await db.execute(categorySql, [images]);
  if (!imageIds.length) return { filters, categories, items: [] };

  const args = [images, filters.minPrice, filters.maxPrice];
  let sql = itemSql;
  if (filters.categories.length) {
    sql += ` AND c.id IN (SELECT ids.id FROM ${idsTable})`;
    args.push(JSON.stringify(filters.categories));
  }
  const [rows] = await db.execute(sql, args);
  const ids = new Set();
  for (const row of rows) {
    row.parts = componentIds(row.parts);
    for (const id of row.parts) ids.add(id);
  }
  const names = new Map();
  if (ids.size) {
    const [parts] = await db.execute(
      `SELECT i.id, i.name FROM dandorak_item i JOIN ${idsTable} ON ids.id = i.id`,
      [JSON.stringify([...ids])]
    );
    for (const { id, name } of parts) if (name.trim()) names.set(id, name);
  }
  const items = rows.sort(orderBy(categories, filters.sort)).map(({ parts, ...item }) => ({
    ...item,
    includedItems: parts.filter(id => names.has(id)).map(id => ({ id, name: names.get(id) }))
  }));
  return { filters, categories, items };
}
