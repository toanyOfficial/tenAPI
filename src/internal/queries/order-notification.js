const ORDER_NOTIFY_STATUS = {
  REQUIRED: 1
};
const KST_TIME_ZONE = 'Asia/Seoul';
const dateKeyFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: KST_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit'
});
const formatKstDateKey = (instant) => {
  const parts = new Map(dateKeyFormatter.formatToParts(instant).map((part) => [part.type, part.value]));
  return `${parts.get('year')}-${parts.get('month')}-${parts.get('day')}`;
};
const getKstTodayTomorrow = (now = new Date()) => {
  const today = formatKstDateKey(now);
  const [year, month, day] = today.split('-').map(Number);
  const tomorrow = new Date(Date.UTC(year, month - 1, day + 1));
  return { today, tomorrow: tomorrow.toISOString().slice(0, 10) };
};
const buildOrderNotificationDisplays = (rows, today) => {
  const byOrderId = new Map();
  for (const row of rows) {
    const orderId = Number(row.order_id);
    const orderDate = String(row.order_day ?? '').slice(0, 10);
    const notifyType = Number(row.notify_type);
    if (!Number.isFinite(orderId) || !orderDate || ![1, 2, 3].includes(notifyType)) continue;
    const notification = byOrderId.get(orderId) ?? {
      orderId,
      orderDate,
      dayKind: orderDate === today ? 'today' : 'tomorrow',
      title: row.title == null ? null : String(row.title),
      notifyType,
      totalProductQuantity: 0,
      version: String(row.notification_version ?? ''),
      details: []
    };
    const itemType = String(row.item_type ?? '').toUpperCase();
    const quantity = Number(row.quantity ?? 0);
    if ((itemType === 'PRODUCT' || itemType === 'GOODS') && Number.isFinite(quantity)) {
      notification.details.push({ menuName: String(row.menu_name ?? '이름 없음'), quantity, itemType });
      if (itemType === 'PRODUCT') notification.totalProductQuantity += quantity;
    }
    byOrderId.set(orderId, notification);
  }
  return [...byOrderId.values()];
};

export { ORDER_NOTIFY_STATUS, buildOrderNotificationDisplays, formatKstDateKey, getKstTodayTomorrow };
