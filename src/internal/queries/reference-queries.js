import { sql } from 'drizzle-orm';
import { toRows } from './db-results.js';
import { db } from './context.js';

async function searchDandorakItems(keyword) {
  const likeKeyword = `%${keyword}%`;
  const result = await db.execute(
    keyword
      ? sql`
          select id, name, long_name
          from dandorak_item
          where name like ${likeKeyword}
             or long_name like ${likeKeyword}
          order by id asc
          limit 200
        `
      : sql`
          select id, name, long_name
          from dandorak_item
          order by id asc
          limit 200
        `
  );
  return toRows(result).map((row) => ({
    id: Number(row.id ?? 0),
    name: String(row.name ?? ''),
    long_name: row.long_name ? String(row.long_name) : null
  }));
}

export { searchDandorakItems };
