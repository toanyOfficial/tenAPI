import { selectableItemIds } from './queries/order-queries.js';
import * as q from './queries/index.js';
import { sql } from 'drizzle-orm';
import { db, snapshot } from './queries/context.js';
import { requireValue, InputError, phone } from './input.js';

const sales = {
  day: q.fetchDailySales,
  dayType: q.fetchDailyItemTypeSales,
  dayItem: q.fetchDailyItemSales,
  dayCategory: q.fetchDailyCategorySales,
  monthItem: q.fetchMonthlyItemSales,
  monthCategory: q.fetchMonthlyCategorySales
};
const compact = (v) => v.slice(0, 7).replace('-', '');
function ids(value) {
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return [];
    }
  }
  return Array.isArray(value) ? value.map((i) => Number(i?.id ?? i)).filter(Number.isSafeInteger) : [];
}
async function regular(id, a, p) {
  const all = a.scopes.includes('regular:all');
  const manager = a.scopes.includes('regular:manager');
  const clients = await q.fetchRegularOrderClients(
    manager ? a.subject : null,
    all,
    manager ? null : a.subject
  );
  if (id === 'W027') return clients;
  if (id === 'W029') {
    const selected = p.clientIds ? clients.filter((c) => p.clientIds.includes(c.id)) : clients;
    requireValue(selected.length && (!p.clientIds || selected.length === p.clientIds.length), 404);
    const items = new Set(selected.flatMap((c) => ids(c.itemSet)));
    const categories = new Set(selected.flatMap((c) => ids(c.categorySet)));
    return {
      items: (await q.fetchRegularOrderItemClientItems()).filter((i) => items.has(i.itemClientId)),
      categoryItems: (await q.fetchRegularOrderCategoryItems()).filter((i) => categories.has(i.categoryId)),
      transport: await q.fetchRegularOrderTransportItem()
    };
  }
  const client = clients.find((c) => c.id === (p.id ?? p.clientId));
  requireValue(client?.phone, 404);
  if (id === 'W028') return q.fetchRegularOrderPaymentProfile(client.phone);
  if (id === 'W030')
    return p.startMonth
      ? q.fetchRegularOrderHeaderIdsInRange(client, p.startMonth, p.endMonth)
      : q.fetchRegularOrderHistory(client, p.limitPast ?? 5);
  return (p.axis === 'settlement' ? q.fetchRegularSettlementByMonth : q.fetchRegularSettlementItems)(
    client,
    p.startMonth,
    p.endMonth
  );
}
async function preview(p, owner) {
  const { prices } = await q.readOrderServicePrices();
  if (!p.items) return { service_prices: prices };
  const [rows] = p.items.length
    ? await db.execute(
        sql`select id,item_type from dandorak_item where id in (${sql.join(
          p.items.map((i) => i.itemId),
          sql`, `
        )})`
      )
    : [[]];
  const types = new Map(rows.map((i) => [i.id, i.item_type]));
  let quantity = 0;
  for (const { itemId, quantity: count } of p.items) {
    requireValue(types.has(itemId));
    if (q.countsForPickup(itemId, types.get(itemId))) quantity += count;
  }
  const client = owner ? await q.registeredClientCharges(owner) : null;
  const store = p.fulfillmentMethod === 'STORE_PICKUP';
  if (client) {
    const { delivery_quantity: deliveryQuantity } = q.registeredClientServiceQuantities(
      client,
      p.pickupRequired,
      store
    );
    const total = deliveryQuantity * prices.delivery;
    requireValue(Number.isSafeInteger(total) && total <= 2147483647);
    return {
      service_prices: prices,
      service_charge_policy: 'REGISTERED_LEGACY_119',
      charges: { deliveryQuantity, pickupQuantity: 0, deliveryAmount: total, pickupAmount: 0, total }
    };
  }
  return {
    service_prices: prices,
    charges: q.calculateServiceCharges({
      servicePrices: prices,
      deliveryFee: store ? 0 : p.deliveryFee,
      pickupRequired: p.pickupRequired,
      productQuantity: quantity
    })
  };
}
async function query(id, a, p) {
  const owner = a.scopes.includes('order:all') ? undefined : a.subject;
  switch (id) {
    case 'W001':
      switch (p.purpose) {
        case 'customer':
          return { customer: await q.findCustomerByPhone(a.subject) };
        case 'manager':
          return { clients: await q.findManagerClientsByPhone(a.subject) };
        case 'history':
          return { hasHistory: await q.hasOrderHistoryByPhone(a.subject) };
      }
      throw new InputError();
    case 'W002':
      return {
        goods: await q.fetchCustomerGoodsMenuItems(),
        productSets: await q.fetchCustomerIncludedItemSets()
      };
    case 'W003':
      return q.fetchCustomerProductMenuCategories();
    case 'W004':
      return q.fetchDistrictPolicy(p.province, p.district);
    case 'W005':
      return q.fetchMarketingSurveyQuestions(p.type);
    case 'W006': {
      const { categories, items } = await q.fetchCategoryAndItems();
      return {
        categories,
        items,
        delivery: items.find((i) => i.id === 119) ?? null,
        current: await q.readCurrentMenu(),
        selectableItemIds: await selectableItemIds(phone(a.subject) ? a.subject : null)
      };
    }
    case 'W007':
      return q.fetchOrderMenuCategories(p.phone);
    case 'W008':
      return q.fetchKeymapItems(p.categoryId, p.phone);
    case 'W009':
      return q.fetchChecklist();
    case 'W010':
      return q.searchDandorakItems(p.keyword ?? '');
    case 'W011':
      return q.fetchSenders();
    case 'W012':
      if (p.mode === 'history') return q.fetchOrderHistoryPage({ ...p, phone: owner, limit: 10 });
      return {
        orders:
          p.mode === 'latest'
            ? await q.fetchRecentOrderSummaries(p.limit, owner, p.offset)
            : await q.fetchOrderSummaries({ date: p.date, phone: owner })
      };
    case 'W013': {
      const digits = p.phone.replace(/\D/g, '');
      if (!digits) return { paymentRequest: null, channelNickname: null };
      requireValue(!owner || digits === owner.replace(/\D/g, ''), 403);
      return {
        paymentRequest: await q.fetchLatestOrderPaymentRequestByPhone(digits),
        channelNickname: await q.fetchLatestChannelNicknameByPhone(digits)
      };
    }
    case 'W014':
      return q.fetchCustomerRecentOrders({
        phone: a.subject,
        sort: p.sort ?? 'date_desc',
        limit: p.limit ?? 5,
        offset: p.offset ?? 0
      });
    case 'W015':
      if (a.scopes.includes('order:version')) {
        const detail = await q.fetchOrderDetail(p.id);
        const [[row]] = await db.execute(
          sql`SELECT revision FROM tenapi_order_versions WHERE order_id=${p.id}`
        );
        return { ...detail, version: row?.revision ?? 0 };
      }
      return q.fetchOrderDetail(p.id);
    case 'W016':
      return q.fetchOrderLookupList(p);
    case 'W017':
      return q.fetchOrderLookupDetail(p.id);
    case 'W018':
      return q.fetchInternalDbData(p.id);
    case 'W019':
      return q.fetchDeliveryOrders(p.date);
    case 'W020':
      return q.fetchDeliveryMapOrders(p.date);
    case 'W021':
      return {
        categories: await q.fetchKitchenCategorySummary(p.date),
        orders: await q.fetchKitchenOrders(p.date)
      };
    case 'W022':
      return Object.fromEntries(await q.fetchOrderQuoteDetailTotals(p.orderIds));
    case 'W023':
      return sales[p.axis]({ ...p, startMonth: compact(p.startDate), endMonth: compact(p.endDate) });
    case 'W024': {
      const last = new Date(Date.UTC(+p.month.slice(0, 4), +p.month.slice(5), 0));
      return q.fetchMonthlyStatus(p.month + '-01', last.toISOString().slice(0, 10));
    }
    case 'W025':
      return q.fetchPendingOrderNotifications();
    case 'W026':
      return q.fetchEmployeeSchedulesInRange(p.startDate, p.endDate);
    case 'W027':
    case 'W028':
    case 'W029':
    case 'W030':
    case 'W031':
      return regular(id, a, p);
    case 'W032':
      return {
        quotes: await q.fetchQuoteListByOrderHeaderId(p.id),
        primary: await q.fetchPrimaryQuoteByOrderHeaderId(p.id),
        edited: await q.hasEditedQuoteByOrderHeaderId(p.id)
      };
    case 'W033':
      return q.fetchConsolidatedQuoteCandidates(p.orderId, p);
    case 'W034':
      return q.fetchQuoteById(p.id);
    case 'W035':
      return q.fetchPositions(p.itemIds);
    case 'W127':
      return q.fetchCustomerDuplicateOrders(a.subject, p.date);
    case 'W130':
      return preview(p, owner ?? p.phone);
    default:
      throw new InputError(404);
  }
}
// Reserve at most one internal connection for long summaries per process.
export function reader(pool) {
  let reporting = false;
  return async (route, actor, input) => {
    const report = ['W023', 'W024', 'W031'].includes(route.id);
    if (report && reporting) throw new InputError(429);
    if (report) reporting = true;
    try {
      return await snapshot(pool, () => query(route.id, actor, input));
    } finally {
      if (report) reporting = false;
    }
  };
}
