export async function selectOrders(connection, deliveryDate, testMode) {
  const limit = testMode ? ' LIMIT 1' : '';
  const [headers] = await connection.query(
    `SELECT header.id, header.phone, header.address, header.order_date, header.title
       FROM dandorak_order_header header
      WHERE DATE(header.order_date) = ?
        AND coalesce(header.cancel_yn, 0) <> 1
      ORDER BY header.id DESC${limit}`,
    [deliveryDate]
  );
  return withDetails(connection, headers);
}

export async function withDetails(connection, headers) {
  if (!headers.length) return [];

  const ids = headers.map(({ id }) => id);
  const placeholders = ids.map(() => '?').join(', ');
  const [details] = await connection.query(
    `SELECT detail.header_id, item.name, detail.quantity
       FROM dandorak_order_detail detail
       INNER JOIN dandorak_item item ON detail.item_id = item.id
       INNER JOIN dandorak_item_position position ON item.id = position.item_id
       INNER JOIN dandorak_category category ON position.category_id = category.id
      WHERE detail.header_id IN (${placeholders})
        AND category.id IN (1,2,3,4,5,6,7,8,9)
      ORDER BY detail.header_id`,
    ids
  );
  const detailsByHeader = new Map();
  for (const detail of details) {
    const group = detailsByHeader.get(detail.header_id) ?? [];
    group.push(detail);
    detailsByHeader.set(detail.header_id, group);
  }
  return headers.map((header) => ({ header, details: detailsByHeader.get(header.id) ?? [] }));
}
