import { requireValue as check } from '../input.js';
import { expect } from '../resources/input.js';
const order =
  'orderDateTime phone title address roadAddress detailedAddress province district receiverPhone latitude longitude remarks checklistIds fulfillmentMethod pickupReadyAt pickupScheduleType channelNickname outdoorOption pickupFeeWaived paymentRequest serviceChargeMode items';
const fields = {
  69: 'date time province district',
  70: 'version detailedAddress remarks',
  71: 'version',
  72: 'latitude longitude address roadAddress',
  73: 'senderId idx departTime',
  74: 'date completeFlag idx title sender departTime orderTime receiver remarks checklistIds',
  75: 'officePaymentYn',
  76: '',
  77: 'version expectedCancelled cancelled',
  78: order + ' marketingResults',
  79: order + ' version',
  80: 'clientId orderDate departTime detailedAddress remarks pickupRequested payment rows',
  81: '',
  82: 'title client_name phone address discount_amount memo details',
  83: 'orderId monthly startDate endDate dateField types completed taxCompleted officePayment includeMonthlyTax includeMonthlyPayment',
  84: '',
  85: 'payment',
  86: 'orderId',
  87: 'completed',
  88: 'completed',
  126: '',
  128: ''
};
const paymentFields =
  'paymentMethod receiptType cashReceiptPurpose receiptIdentifierType receiptIdentifier cardNumberEncrypted cardExpiryMonth cardExpiryYear cardHolderName taxInvoiceBusinessNumber taxInvoiceCompanyName taxInvoiceCeoName taxInvoiceAddress taxInvoiceBusinessType taxInvoiceBusinessItem taxInvoiceEmail paymentMemo requestedAt';
const methods = ['CARD_ONLINE', 'CARD_ONSITE', 'BANK_TRANSFER', 'CASH', 'MIXED', 'OTHER'];
const types = ['TAX_INVOICE', 'CASH_RECEIPT', 'BANK_NONE', 'CARD_ONSITE', 'CARD_ONLINE'];
const positive = (v, max = Number.MAX_SAFE_INTEGER) => Number.isSafeInteger(v) && v > 0 && v <= max;
const text = (v, n = 255) => typeof v === 'string' && v.length <= n;
const date = (v) =>
  text(v, 10) &&
  /^[1-9]\d{3}-\d\d-\d\d$/.test(v) &&
  Number.isFinite(Date.parse(v)) &&
  new Date(v).toISOString().slice(0, 10) === v;
const clock = (v) => text(v, 4) && /^([01]\d|2[0-3])[0-5]\d$/.test(v);
const list = (v) => Array.isArray(v) && v.length <= 200;
function exact(v, keys) {
  check(
    v &&
      typeof v === 'object' &&
      !Array.isArray(v) &&
      Object.keys(v).every((k) => k && keys.split(' ').includes(k))
  );
}
function payment(v, regular = false) {
  exact(v, paymentFields);
  check((regular ? methods.slice(0, 3) : methods).includes(v.paymentMethod));
  if (!regular) check(['NONE', 'CASH_RECEIPT', 'TAX_INVOICE'].includes(v.receiptType));
  for (const [k, val] of Object.entries(v))
    if (val != null && !['cardExpiryMonth', 'cardExpiryYear'].includes(k)) check(text(val, 1024));
  if (v.cardNumberEncrypted != null)
    check(
      v.paymentMethod === 'CARD_ONLINE' &&
        /^aes-256-gcm:[A-Za-z0-9+/]{16}:[A-Za-z0-9+/]{22}==:[A-Za-z0-9+/]+={0,2}$/.test(v.cardNumberEncrypted)
    );
  if (v.cardExpiryMonth != null) check(positive(v.cardExpiryMonth, 12));
  if (v.cardExpiryYear != null) check(positive(v.cardExpiryYear, 9999));
  if (v.requestedAt != null)
    check(
      date(v.requestedAt.slice(0, 10)) &&
        /^[\d-]{10}[ T]([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(v.requestedAt)
    );
  if (v.cashReceiptPurpose != null)
    check(['INCOME_DEDUCTION', 'EXPENSE_PROOF'].includes(v.cashReceiptPurpose));
  if (v.receiptIdentifierType != null)
    check(['PHONE', 'RESIDENT_NO', 'BUSINESS_NO', 'OTHER'].includes(v.receiptIdentifierType));
  return Object.fromEntries(paymentFields.split(' ').map((k) => [k, v[k] ?? null]));
}
function filters(x) {
  if (x.orderId !== undefined) {
    exact(x, 'orderId monthly');
    check(/^[1-9]\d{0,14}$/.test(x.orderId) && [undefined, 'true', 'false'].includes(x.monthly));
    return { orderId: Number(x.orderId), monthly: x.monthly === 'true' };
  }
  check(
    !('monthly' in x) &&
      date(x.startDate) &&
      date(x.endDate) &&
      x.startDate <= x.endDate &&
      Date.parse(x.endDate) - Date.parse(x.startDate) <= 366 * 86400000
  );
  x.dateField ??= 'order';
  check(['order', 'requested'].includes(x.dateField));
  for (const key of ['types', 'completed', 'taxCompleted', 'officePayment']) {
    const options = key === 'types' ? types : ['0', '1'];
    const selected = x[key] === undefined ? options : x[key] === '' ? [] : x[key].split(',');
    check(selected.length <= options.length && selected.every((v) => options.includes(v)));
    x[key] = key === 'types' ? selected : selected.map(Number);
  }
  for (const key of ['includeMonthlyTax', 'includeMonthlyPayment']) {
    check([undefined, 'true', 'false'].includes(x[key]));
    x[key] = x[key] !== 'false';
  }
  return x;
}
export function validate(n, x, actor) {
  exact(x, fields[n]);
  if (n === 83) return filters(x);
  if ([70, 77, 79].includes(n)) check(Number.isSafeInteger(x.version) && x.version >= 0);
  if ([74, 78, 79].includes(n))
    check(list(x.checklistIds) && x.checklistIds.every((v) => positive(v, 65535)));
  for (const k of [
    'title',
    'phone',
    'receiver',
    'receiverPhone',
    'remarks',
    'address',
    'roadAddress',
    'detailedAddress',
    'province',
    'district',
    'outdoorOption',
    'channelNickname',
    'memo',
    'client_name',
    'pickupReadyAt'
  ])
    if (x[k] != null) check(text(x[k], ['remarks', 'memo'].includes(k) ? 4096 : 255));
  for (const k of ['sender', 'senderId', 'idx'])
    if (x[k] != null) check(Number.isInteger(x[k]) && x[k] >= 0 && x[k] <= (k === 'idx' ? 32767 : 127));
  for (const k of ['departTime', 'orderTime']) if (x[k] != null) check(clock(x[k]));
  if (n === 72 || x.latitude != null || x.longitude != null)
    check(
      Number.isFinite(x.latitude) &&
        Math.abs(x.latitude) <= 90 &&
        Number.isFinite(x.longitude) &&
        Math.abs(x.longitude) <= 180
    );
  switch (n) {
    case 69:
      check(
        date(x.date) &&
          text(x.time, 5) &&
          /^(1[0-8]):[0-5]\d$/.test(x.time) &&
          text(x.province) &&
          text(x.district)
      );
      break;
    case 70:
      check(text(x.detailedAddress) && text(x.remarks, 4096));
      break;
    case 71:
      check(text(x.version, 19) && /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(x.version));
      break;
    case 73:
      check(Object.keys(x).length > 0);
      break;
    case 74:
      check(
        date(x.date) && [null, '0', '1'].includes(x.completeFlag) && fields[n].split(' ').every((k) => k in x)
      );
      break;
    case 75:
      check([0, 1].includes(x.officePaymentYn));
      break;
    case 77:
      check(typeof x.expectedCancelled === 'boolean' && typeof x.cancelled === 'boolean');
      break;
    case 78:
    case 79: {
      check(
        text(x.orderDateTime, 16) &&
          x.orderDateTime.length === 16 &&
          date(x.orderDateTime.slice(0, 10)) &&
          /T([01]\d|2[0-3]):[0-5]\d$/.test(x.orderDateTime)
      );
      check(text(x.phone, 32) && /^\d{8,11}$/.test(x.phone));
      const admin = actor.scopes.includes('checkout:admin');
      expect(admin || x.phone === actor.subject, 'FORBIDDEN', 403);
      check([undefined, 'DELIVERY', 'STORE_PICKUP'].includes(x.fulfillmentMethod));
      check([undefined, null, 'timed', 'next_morning'].includes(x.pickupScheduleType));
      check([undefined, 'AUTO', 'MANUAL', 'PRESERVE'].includes(x.serviceChargeMode));
      check([undefined, true, false].includes(x.pickupFeeWaived));
      if (!admin) check(!x.pickupFeeWaived && [undefined, 'AUTO'].includes(x.serviceChargeMode), 403);
      check(
        list(x.items) && x.items.length && new Set(x.items.map((i) => i?.itemId)).size === x.items.length
      );
      for (const it of x.items) {
        exact(it, 'itemId menuName quantity');
        check(positive(it.itemId) && positive(it.quantity, 32767) && text(it.menuName, 128));
      }
      if (x.marketingResults !== undefined) {
        check(list(x.marketingResults));
        for (const m of x.marketingResults) {
          exact(m, 'qId aId comment');
          check(text(m.qId, 50) && text(m.aId, 50) && (m.comment == null || text(m.comment, 1024)));
        }
      }
      if (n === 79 || x.paymentRequest != null) x.paymentRequest = payment(x.paymentRequest);
      break;
    }
    case 80:
      check(
        positive(x.clientId) &&
          date(x.orderDate) &&
          clock(x.departTime) &&
          text(x.detailedAddress) &&
          text(x.remarks, 4096) &&
          [true, false, undefined].includes(x.pickupRequested)
      );
      if (x.payment != null) x.payment = payment(x.payment, true);
      check(list(x.rows) && x.rows.length);
      for (const row of x.rows) {
        exact(row, 'itemId itemClientId qty');
        check(
          ((positive(row.itemId) && row.itemClientId == null) ||
            (positive(row.itemClientId) && row.itemId == null)) &&
            positive(row.qty, 32767)
        );
      }
      break;
    case 82: {
      check(
        list(x.details) &&
          Number.isSafeInteger(x.discount_amount) &&
          x.discount_amount >= 0 &&
          fields[n].split(' ').every((k) => k in x)
      );
      let sum = 0;
      for (const d of x.details) {
        exact(d, 'menu_name quantity unit_price sort_order memo');
        check(
          text(d.menu_name, 128) &&
            positive(d.quantity, 32767) &&
            Number.isSafeInteger(d.unit_price) &&
            d.unit_price >= 0 &&
            Number.isSafeInteger(d.sort_order) &&
            d.sort_order >= 0 &&
            (d.memo == null || text(d.memo))
        );
        sum += d.quantity * d.unit_price;
      }
      check(sum <= 2147483647 && sum >= x.discount_amount);
      break;
    }
    case 85:
      x.payment = payment(x.payment);
      break;
    case 86:
      check(positive(x.orderId));
      break;
    case 87:
    case 88:
      check(typeof x.completed === 'boolean');
  }
  return x;
}
