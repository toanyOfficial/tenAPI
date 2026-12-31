// Adapted from dandorak_web e8514ac, lib/order-notification.ts
const ORDER_NOTIFY_STATUS = {
  NONE: 0,
  REQUIRED: 1,
  COMPLETED: 2
};
const ORDER_NOTIFY_TYPE = {
  NONE: 0,
  CREATE: 1,
  UPDATE: 2,
  CANCEL: 3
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
const kstOrderDateKey = (orderDate) => {
  if (orderDate instanceof Date) return formatKstDateKey(orderDate);
  const explicitDate = orderDate.trim().match(/^(\d{4})-(\d{2})-(\d{2})(?:[T\s]|$)/u);
  if (!explicitDate) throw new Error('ORDER_NOTIFICATION_INVALID_ORDER_DATE');
  return `${explicitDate[1]}-${explicitDate[2]}-${explicitDate[3]}`;
};
const resolveOrderNotification = (orderDate, operation, now = new Date()) => {
  const targetDate = kstOrderDateKey(orderDate);
  const { today, tomorrow } = getKstTodayTomorrow(now);
  const isTarget = targetDate === today || targetDate === tomorrow;
  const notifyType =
    operation === 'CREATE'
      ? ORDER_NOTIFY_TYPE.CREATE
      : operation === 'UPDATE'
        ? ORDER_NOTIFY_TYPE.UPDATE
        : ORDER_NOTIFY_TYPE.CANCEL;
  return {
    notifyStatus: isTarget ? ORDER_NOTIFY_STATUS.REQUIRED : ORDER_NOTIFY_STATUS.NONE,
    notifyType: isTarget ? notifyType : ORDER_NOTIFY_TYPE.NONE,
    targetDate,
    today,
    tomorrow,
    isTarget
  };
};
const notificationWriteValues = (orderDate, operation, now = new Date()) => {
  const decision = resolveOrderNotification(orderDate, operation, now);
  if (!decision.isTarget && operation !== 'CREATE') return null;
  return { notifyStatus: decision.notifyStatus, notifyType: decision.notifyType };
};
const canonicalItemQuantities = (items) =>
  items.map((item) => `${Number(item.itemId)}:${Number(item.quantity)}`).sort();
const hasOrderMenuQuantityChanges = (existingItems, incomingItems) => {
  if (existingItems.length !== incomingItems.length) return true;
  const existing = canonicalItemQuantities(existingItems);
  const incoming = canonicalItemQuantities(incomingItems);
  return existing.some((item, index) => item !== incoming[index]);
};
export { ORDER_NOTIFY_STATUS, hasOrderMenuQuantityChanges, notificationWriteValues };
