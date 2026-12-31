import { eq, inArray, asc } from 'drizzle-orm';
import { dandorakItemPosition, dandorakCategory } from './schema.js';
import { db } from './context.js';

const fetchPositions = async (itemIds) =>
  itemIds.length
    ? db
        .select({
          itemId: dandorakItemPosition.itemId,
          comparativeQuoteName: dandorakCategory.comparativeQuoteName,
          sequence: dandorakItemPosition.seq
        })
        .from(dandorakItemPosition)
        .leftJoin(dandorakCategory, eq(dandorakCategory.id, dandorakItemPosition.categoryId))
        .where(inArray(dandorakItemPosition.itemId, itemIds))
        .orderBy(asc(dandorakItemPosition.seq))
    : [];

export { fetchPositions };
