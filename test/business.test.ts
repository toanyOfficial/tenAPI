import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculateStandardCharges, selectServiceCharges } from '../src/dandorak/domain/service-charges';
import { calculateIntegerQuote, quoteSynchronizationTargets } from '../src/dandorak/domain/quotes';
import { reviewMappingGroup, assertGroupCompletion } from '../src/dandorak/domain/payment-mapping';
import { changeCancellation, assertAbortable, assertReadAccess, isPublicMenuCandidate } from '../src/dandorak/domain/orders';
import { previousDayCutoff, withinCustomerOrderWindow, dailyPaymentReminderDue, nextDayOrderReminderDue, recentPaymentRequest } from '../src/dandorak/domain/business-time';
import { paginationWindow } from '../src/dandorak/domain/pagination';
import { specification } from '../src/dandorak/spec/catalog';
const standard = { baseDeliveryFee: '10000', deliveryUnitPrice: '3000', pickupUnitPrice: '1000',
  items: [{ type: 'PRODUCT' as const, quantity: '3' }], pickupRequired: false, pickupFeeWaived: false };
for (const [name, input, expected] of [
  ['no pickup', {}, ['4', '0', '12000']],
  ['waived pickup', { pickupRequired: true, pickupFeeWaived: true }, ['4', '0', '12000']],
  ['paid pickup below delivery fee', { pickupRequired: true }, ['8', '0', '24000']],
  ['paid pickup at exact boundary', { pickupRequired: true, items: [{ type: 'PRODUCT', quantity: '10' }] }, ['4', '10', '22000']],
  ['paid pickup above boundary', { pickupRequired: true, items: [{ type: 'PRODUCT', quantity: '11' }] }, ['4', '11', '23000']],
  ['zero base fee', { baseDeliveryFee: '0' }, ['0', '0', '0']],
] as const) {
  test(`standard charge policy: ${name}`, () => {
    const plan = calculateStandardCharges({ ...standard, ...input });
    assert.deepEqual([plan.lines[0]?.quantity, plan.lines[1]?.quantity, plan.totalAmount], expected);
    assert.deepEqual(plan.lines.map(line => line.itemId), ['119', '91']);
  });
}
test('PRODUCT side dishes count; GOODS and OTHER do not contribute to pickup', () => {
  const plan = calculateStandardCharges({ ...standard, pickupRequired: true,
    items: [{ type: 'PRODUCT', quantity: '6' }, { type: 'PRODUCT', quantity: '4' },
      { type: 'GOODS', quantity: '100' }, { type: 'OTHER', quantity: '100' }] });
  assert.equal(plan.lines[1]?.quantity, '10');
});
test('charges preserve exact won beyond Number.MAX_SAFE_INTEGER and reject invalid input', () => {
  const plan = calculateStandardCharges({ ...standard, baseDeliveryFee: '9007199254740993', deliveryUnitPrice: '1' });
  assert.equal(plan.totalAmount, '9007199254740993');
  for (const patch of [{ deliveryUnitPrice: '0' }, { baseDeliveryFee: '-1' }, { pickupUnitPrice: '1.5' }]) {
    assert.throws(() => calculateStandardCharges({ ...standard, ...patch }));
  }
});
test('unchanged basis preserves stored unit prices; explicit recalculation uses current DB snapshot', () => {
  const old = calculateStandardCharges(standard);
  const calculate = () => calculateStandardCharges({ ...standard, deliveryUnitPrice: '5000' });
  const options = { feeBasis: 'trusted-basis-v1', previous: { feeBasis: 'trusted-basis-v1', plan: old }, isAdministrator: false, calculate };
  assert.deepEqual(selectServiceCharges({ ...options, selection: { mode: 'AUTO', recalculate: false } }), old);
  assert.deepEqual(selectServiceCharges({ ...options, selection: { mode: 'AUTO', recalculate: true } }), calculate());
  assert.throws(() => selectServiceCharges({ ...options, feeBasis: 'changed', selection: { mode: 'PRESERVE' } }), { code: 'CONFLICT' });
  assert.throws(() => selectServiceCharges({ ...options, selection: { mode: 'MANUAL', plan: old } }), { code: 'FORBIDDEN' });
  assert.deepEqual(selectServiceCharges({ ...options, isAdministrator: true, selection: { mode: 'MANUAL', plan: old } }), old);
  assert.throws(() => selectServiceCharges({ ...options, isAdministrator: true,
    selection: { mode: 'MANUAL', plan: { ...old, totalAmount: '1' } } }));
});
test('integer quote totals are exact; edited and split quotes are preserved', () => {
  assert.deepEqual(calculateIntegerQuote([{ quantity: '3', unitPrice: '9007199254740993' }], '2'), {
    lineAmounts: ['27021597764222979'], totalAmount: '27021597764222979', discountAmount: '2', finalAmount: '27021597764222977'
  });
  assert.throws(() => calculateIntegerQuote([{ quantity: '1', unitPrice: '10' }], '11'), { code: 'CONTRACT_UNRESOLVED' });
  assert.deepEqual(quoteSynchronizationTargets([
    { id: 'base', isEdited: false, isSplit: false }, { id: 'edited', isEdited: true, isSplit: false },
    { id: 'split', isEdited: false, isSplit: true }
  ]), { synchronizeIds: ['base'], preserveIds: ['edited', 'split'] });
});
const q = [{ key: 'q1', availableAmount: '100', isCancelled: false }];
const p = [{ key: 'p1', availableAmount: '40', isCancelled: false }, { key: 'p2', availableAmount: '60', isCancelled: false }];
const links = [{ quoteKey: 'q1', paymentKey: 'p1', amount: '40' }, { quoteKey: 'q1', paymentKey: 'p2', amount: '60' }];
test('payment mapping supports 1:N and completes the whole group', () => {
  const result = reviewMappingGroup(q, p, links);
  assert.deepEqual(result, { quoteTotal: '100', paymentTotal: '100', mappedAmount: '100', receivableAmount: '0', advanceAmount: '0', balanced: true });
  assertGroupCompletion(result);
  const partial = reviewMappingGroup(q, p, [links[0]!]);
  assert.equal(partial.balanced, false);
  assert.throws(() => assertGroupCompletion(partial));
});
test('payment mapping separates receivables from advances without negative amounts', () => {
  const short = reviewMappingGroup(q, [p[0]!], [links[0]!]);
  assert.equal(short.receivableAmount, '60'); assert.equal(short.advanceAmount, '0'); assertGroupCompletion(short);
  const extra = reviewMappingGroup(q, [{ ...p[0]!, availableAmount: '150' }], [{ ...links[0]!, amount: '100' }]);
  assert.equal(extra.receivableAmount, '0'); assert.equal(extra.advanceAmount, '50'); assertGroupCompletion(extra);
});
test('cancelled, duplicate, nonpositive and overallocated payment sources are rejected', () => {
  assert.throws(() => reviewMappingGroup(q, [{ ...p[0]!, isCancelled: true }], [links[0]!]));
  assert.throws(() => reviewMappingGroup(q, p, [{ ...links[0]!, amount: '0' }]));
  assert.throws(() => reviewMappingGroup(q, p, [{ ...links[0]!, amount: '-1' }]));
  assert.throws(() => reviewMappingGroup(q, p, [links[0]!, links[0]!]));
  assert.throws(() => reviewMappingGroup(q, p, [{ ...links[0]!, amount: '41' }]));
  assert.throws(() => reviewMappingGroup([...q, ...q], p, links));
});
test('cancel/restore are explicit, versioned and restoration requires verified admin', () => {
  const active = { version: '7', cancelled: false };
  assert.deepEqual(changeCancellation(active, 'CANCEL', '7', false), { cancelled: true, refreshAvailability: true, sendCancellation: true });
  assert.deepEqual(changeCancellation({ ...active, cancelled: true }, 'CANCEL', '7', false), { cancelled: true, refreshAvailability: false, sendCancellation: false });
  assert.throws(() => changeCancellation(active, 'CANCEL', '6', true), { code: 'CONFLICT' });
  assert.throws(() => changeCancellation(active, 'RESTORE', '7', false), { code: 'FORBIDDEN' });
  assert.deepEqual(changeCancellation({ ...active, cancelled: true }, 'RESTORE', '7', true), { cancelled: false, refreshAvailability: true, sendCancellation: false });
  assert.throws(() => assertAbortable('COMMITTED'), { code: 'CONFLICT' }); assertAbortable('PENDING'); assertAbortable('ABORTED');
});
test('public menu requires categories 1 through 9 and an image', () => {
  for (const categoryId of [1, 9]) assert.equal(isPublicMenuCandidate({ categoryId, image: 'menu.jpg' }), true);
  for (const categoryId of [0, 10, 1.5]) assert.equal(isPublicMenuCandidate({ categoryId, image: 'menu.jpg' }), false);
  assert.equal(isPublicMenuCandidate({ categoryId: 1, image: null }), false);
  assert.equal(isPublicMenuCandidate({ categoryId: 1, image: ' ' }), false);
});
test('service scope, role and object ownership decisions are all required', () => {
  const own = { serviceScopeAllowed: true, roleAllowed: true, ownsObject: true, canReadOthers: false };
  assertReadAccess(own);
  for (const patch of [{ serviceScopeAllowed: false }, { roleAllowed: false }, { ownsObject: false }]) {
    assert.throws(() => assertReadAccess({ ...own, ...patch }), { code: 'FORBIDDEN' });
  }
});
test('caller policy helper uses previous day 15:00 KST, including year/leap boundaries', () => {
  assert.equal(previousDayCutoff('2027-01-01').toISOString(), '2026-12-31T06:00:00.000Z');
  assert.equal(previousDayCutoff('2028-03-01').toISOString(), '2028-02-29T06:00:00.000Z');
  assert.equal(withinCustomerOrderWindow('2026-12-11', new Date('2026-12-10T06:00:00Z')), true);
  assert.equal(withinCustomerOrderWindow('2026-12-11', new Date('2026-12-10T06:00:00.001Z')), false);
  assert.throws(() => previousDayCutoff('2026-02-30'));
});
test('job time predicates respect Asia/Seoul and do not execute jobs', () => {
  assert.equal(dailyPaymentReminderDue(new Date('2026-12-10T02:29:59Z')), false);
  assert.equal(dailyPaymentReminderDue(new Date('2026-12-10T02:30:00Z')), true);
  assert.equal(nextDayOrderReminderDue(new Date('2026-12-10T05:59:59Z')), false);
  assert.equal(nextDayOrderReminderDue(new Date('2026-12-10T06:00:00Z')), true);
  assert.equal(recentPaymentRequest(new Date('2026-12-10T06:00:00Z'), new Date('2026-12-10T06:10:00Z')), true);
  assert.equal(recentPaymentRequest(new Date('2026-12-10T06:00:00Z'), new Date('2026-12-10T06:10:00.001Z')), false);
  assert.equal(recentPaymentRequest(new Date('2026-12-10T06:00:00Z'), new Date('2026-12-10T05:59:59Z')), false);
});
test('pagination rejects excessive page size and unsafe offsets', () => {
  assert.deepEqual(paginationWindow(3, 20), { skip: 40, take: 20 });
  assert.throws(() => paginationWindow(1, 101)); assert.throws(() => paginationWindow(Number.MAX_SAFE_INTEGER, 100));
});
test('all 135 API and 8 job requirements remain inventoried without inventing DB schema', () => {
  assert.equal(specification.apis.length, 135); assert.equal(specification.jobs.length, 8);
  assert.equal(new Set(specification.apis.map(api => `${api.method} ${api.path}`)).size, 135);
  assert.deepEqual(specification.apis.map(a => a.id), Array.from({ length: 135 }, (_, i) => `DDK-${String(i + 1).padStart(3, '0')}`));
  assert.match(specification.sha256, /^[a-f0-9]{64}$/);
  assert.equal(specification.apis.find(a => a.id === 'DDK-064')?.path, '/api/v1/dandorak/orders');
});
