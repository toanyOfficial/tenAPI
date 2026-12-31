// Adapted from dandorak_web e8514ac, lib/payment-management-core-service.ts
import { createHash } from 'crypto';
import { sql } from 'drizzle-orm';
import { db } from '../orders/db.js';
const PaymentManagementCoreError = class extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
    this.name = 'PaymentManagementCoreError';
  }
  code;
  status;
};
const DEFAULT_TOLERANCE = 10;
const toRows = (result) => {
  if (Array.isArray(result)) {
    const first = result[0];
    if (Array.isArray(first)) return first;
    return result;
  }
  const withRows = result;
  return Array.isArray(withRows.rows) ? withRows.rows : [];
};
const readInsertId = (result) => {
  if (Array.isArray(result) && result.length > 0) {
    const first = result[0];
    const insertId2 = Number(first?.insertId ?? 0);
    if (Number.isInteger(insertId2) && insertId2 > 0) return insertId2;
  }
  const direct = result;
  const insertId = Number(direct?.insertId ?? 0);
  if (Number.isInteger(insertId) && insertId > 0) return insertId;
  return 0;
};
const toNumber = (value) => {
  const numeric = Number(value ?? 0);
  return Number.isFinite(numeric) ? numeric : 0;
};
const toNullableNumber = (value) => {
  if (value === null || value === void 0) return null;
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
};
const formatOccurredAt = (date, time) => {
  const d = date ? String(date) : null;
  const t = time ? String(time) : null;
  if (!d) return null;
  return t ? `${d} ${t}` : d;
};
const manualStatusLabel = (status) => {
  if (status === 'initial') return '확인필요';
  if (status === 'partially_complete') return '부분처리';
  if (status === 'complete_manual') return '수동완료';
  if (status === 'complete_auto') return '자동완료';
  if (status === 'complete') return '소진완료';
  return '미소진';
};
const normalizeSourceRef = (ref) => {
  const sourceId = Number(ref.sourceId);
  if (
    !['quote', 'card', 'tax', 'remain'].includes(ref.sourceType) ||
    !Number.isInteger(sourceId) ||
    sourceId <= 0
  ) {
    throw new PaymentManagementCoreError('SOURCE_INVALID', '유효하지 않은 source입니다.');
  }
  return { sourceType: ref.sourceType, sourceId };
};
const sideForSource = (sourceType, remainSourceType) => {
  if (sourceType === 'quote') return 'left';
  if (sourceType === 'remain') return remainSourceType === 'quote' ? 'left' : 'right';
  return 'right';
};
const isSettlementSource = (sourceType) =>
  sourceType === 'quote' || sourceType === 'card' || sourceType === 'tax';
const assertUniqueSources = (refs) => {
  const keys = new Set();
  refs.forEach((ref) => {
    const key = `${ref.sourceType}:${ref.sourceId}`;
    if (keys.has(key)) {
      throw new PaymentManagementCoreError('SOURCE_INVALID', '중복 source는 맵핑할 수 없습니다.');
    }
    keys.add(key);
  });
};
const tableColumnCache = new Map();
const getTableColumns = async (executor, tableName) => {
  const cached = tableColumnCache.get(tableName);
  if (cached) return cached;
  const result = await executor.execute(sql`
    select column_name
    from information_schema.columns
    where table_schema = database()
      and table_name = ${tableName}
  `);
  const columns = new Set(toRows(result).map((row) => String(row.column_name)));
  tableColumnCache.set(tableName, columns);
  return columns;
};
const getTaxDateSql = (columns) => {
  if (columns.has('item_date')) return sql.raw('coalesce(t.item_date, t.write_date)');
  if (columns.has('issue_date')) return sql.raw('coalesce(t.issue_date, t.write_date)');
  return sql.raw('t.write_date');
};
const getTaxStatusSql = (columns) => {
  if (columns.has('status')) return sql.raw('t.status');
  return sql.raw("'initial'");
};
const calculatePaymentStatus = ({ hasMapRows, isBalanced, method }) => {
  if (!hasMapRows) return 'initial';
  if (!isBalanced) return 'partially_complete';
  return method === 'auto' ? 'complete_auto' : 'complete_manual';
};
const isAmountBalanced = (leftAmount, rightAmount, tolerance = DEFAULT_TOLERANCE) =>
  Math.abs(leftAmount - rightAmount) <= tolerance;
async function getNextPaymentGroupId(executor = db) {
  const result = await executor.execute(sql`
    select coalesce(max(group_id), 0) + 1 as next_group_id
    from dandorak_payment_order_map
  `);
  const [row] = toRows(result);
  const nextGroupId = Number(row?.next_group_id ?? 1);
  if (!Number.isInteger(nextGroupId) || nextGroupId <= 0) {
    throw new PaymentManagementCoreError('GROUP_INVALID', '다음 group_id를 계산하지 못했습니다.', 500);
  }
  return nextGroupId;
}
async function fetchSourceSnapshot(ref, executor = db) {
  const normalized = normalizeSourceRef(ref);
  if (normalized.sourceType === 'quote') {
    const result2 = await executor.execute(sql`
      select
        q.id as source_id,
        coalesce(q.final_amount, 0) as amount,
        q.status,
        coalesce(oh.cancel_yn, 0) as cancel_yn,
        date_format(convert_tz(oh.order_date, '+00:00', '+09:00'), '%Y-%m-%d') as row_date,
        date_format(convert_tz(oh.order_date, '+00:00', '+09:00'), '%H:%i:%s') as row_time,
        m.group_id,
        m.id as map_id
      from dandorak_quote_header q
      inner join dandorak_order_header oh on oh.id = q.order_header_id
      left join dandorak_payment_order_map m on m.quote_id = q.id
      where q.id = ${normalized.sourceId}
      limit 1
    `);
    const [row2] = toRows(result2);
    if (!row2) throw new PaymentManagementCoreError('SOURCE_NOT_FOUND', 'quote를 찾을 수 없습니다.', 404);
    return {
      ...normalized,
      side: 'left',
      amount: toNumber(row2.amount),
      status: String(row2.status ?? 'initial'),
      groupId: toNullableNumber(row2.group_id),
      mapId: toNullableNumber(row2.map_id),
      isCancelled: toNumber(row2.cancel_yn) === 1,
      remainSourceType: null,
      date: row2.row_date ? String(row2.row_date) : null,
      time: row2.row_time ? String(row2.row_time) : null
    };
  }
  if (normalized.sourceType === 'card') {
    const result2 = await executor.execute(sql`
      select
        c.id as source_id,
        coalesce(c.approval_amount, 0) as amount,
        c.status,
        coalesce(c.cancel_yn, 0) as cancel_yn,
        date_format(c.transaction_date, '%Y-%m-%d') as row_date,
        date_format(c.transaction_time, '%H:%i:%s') as row_time,
        m.group_id,
        m.id as map_id
      from card_approval_details c
      left join dandorak_payment_order_map m on m.card_id = c.id
      where c.id = ${normalized.sourceId}
      limit 1
    `);
    const [row2] = toRows(result2);
    if (!row2) throw new PaymentManagementCoreError('SOURCE_NOT_FOUND', 'card 승인을 찾을 수 없습니다.', 404);
    return {
      ...normalized,
      side: 'right',
      amount: toNumber(row2.amount),
      status: String(row2.status ?? 'initial'),
      groupId: toNullableNumber(row2.group_id),
      mapId: toNullableNumber(row2.map_id),
      isCancelled: toNumber(row2.cancel_yn) === 1,
      remainSourceType: null,
      date: row2.row_date ? String(row2.row_date) : null,
      time: row2.row_time ? String(row2.row_time) : null
    };
  }
  if (normalized.sourceType === 'tax') {
    const columns = await getTableColumns(executor, 'tax_invoice_sales');
    const dateSql = getTaxDateSql(columns);
    const statusSql = getTaxStatusSql(columns);
    const result2 = await executor.execute(sql`
      select
        t.id as source_id,
        t.total_amount as total_amount,
        ${statusSql} as status,
        coalesce(t.cancel_yn, 0) as cancel_yn,
        date_format(${dateSql}, '%Y-%m-%d') as row_date,
        null as row_time,
        m.group_id,
        m.id as map_id
      from tax_invoice_sales t
      left join dandorak_payment_order_map m on m.tax_id = t.id
      where t.id = ${normalized.sourceId}
      limit 1
    `);
    const [row2] = toRows(result2);
    if (!row2)
      throw new PaymentManagementCoreError('SOURCE_NOT_FOUND', '세금계산서를 찾을 수 없습니다.', 404);
    const amountRaw = row2.total_amount;
    if (amountRaw === null || amountRaw === void 0 || amountRaw === '') {
      throw new PaymentManagementCoreError(
        'SOURCE_INVALID',
        `세금계산서 금액(total_amount) 누락: source_id=${normalized.sourceId}`,
        400
      );
    }
    const amount = Number(amountRaw);
    if (Number.isNaN(amount)) {
      throw new PaymentManagementCoreError(
        'SOURCE_INVALID',
        `세금계산서 금액(total_amount) 누락: source_id=${normalized.sourceId}`,
        400
      );
    }
    return {
      ...normalized,
      side: 'right',
      amount,
      status: String(row2.status ?? 'initial'),
      groupId: toNullableNumber(row2.group_id),
      mapId: toNullableNumber(row2.map_id),
      isCancelled: toNumber(row2.cancel_yn) === 1,
      remainSourceType: null,
      date: row2.row_date ? String(row2.row_date) : null,
      time: row2.row_time ? String(row2.row_time) : null
    };
  }
  const result = await executor.execute(sql`
    select
      r.id as source_id,
      r.source_table,
      r.source_id as original_source_id,
      coalesce(r.amount, 0) as amount,
      r.status,
      date_format(r.created_at, '%Y-%m-%d') as row_date,
      date_format(r.created_at, '%H:%i:%s') as row_time,
      m.group_id,
      m.id as map_id
    from settle_remained r
    left join dandorak_payment_order_map m on m.remain_id = r.id
    where r.id = ${normalized.sourceId}
    limit 1
  `);
  const [row] = toRows(result);
  if (!row) throw new PaymentManagementCoreError('SOURCE_NOT_FOUND', 'remain을 찾을 수 없습니다.', 404);
  const remainSourceType = String(row.source_table ?? 'quote');
  return {
    ...normalized,
    side: sideForSource('remain', remainSourceType),
    amount: toNumber(row.amount),
    status: row.status === 'complete' ? 'complete_manual' : 'initial',
    groupId: toNullableNumber(row.group_id),
    mapId: toNullableNumber(row.map_id),
    isCancelled: false,
    remainSourceType,
    date: row.row_date ? String(row.row_date) : null,
    time: row.row_time ? String(row.row_time) : null
  };
}
async function fetchSourceSnapshots(refs, executor = db) {
  const normalizedRefs = refs.map(normalizeSourceRef);
  assertUniqueSources(normalizedRefs);
  const snapshots = [];
  for (const ref of normalizedRefs) {
    snapshots.push(await fetchSourceSnapshot(ref, executor));
  }
  return snapshots;
}
const validateSourceSnapshots = (sources, groupId) => {
  const errors = [];
  sources.forEach((source) => {
    if (source.isCancelled) {
      errors.push(`${source.sourceType}:${source.sourceId} is cancelled.`);
    }
    if (source.groupId && source.groupId !== groupId) {
      errors.push(`${source.sourceType}:${source.sourceId} already belongs to group ${source.groupId}.`);
    }
    if (source.amount <= 0) {
      errors.push(`${source.sourceType}:${source.sourceId} amount must be greater than 0.`);
    }
  });
  return errors;
};
const isEditableMappingStatus = (source, groupId) => {
  if (source.status === 'initial' || source.status === 'partially_complete') return true;
  if (
    (source.status === 'complete_manual' || source.status === 'complete_auto') &&
    groupId != null &&
    source.groupId === groupId
  )
    return true;
  return false;
};
const validateEditableMappingStatuses = (sources, groupId, label) =>
  sources.flatMap((source) =>
    isEditableMappingStatus(source, groupId)
      ? []
      : [`${source.sourceType}:${source.sourceId} cannot be ${label} from status ${source.status}.`]
  );
const allocateUsedAmounts = (sources, targetAmount) => {
  let remaining = targetAmount;
  return sources
    .map((source) => {
      const amount = Math.max(0, Math.min(source.amount, remaining));
      remaining -= amount;
      return {
        sourceType: source.sourceType,
        sourceId: source.sourceId,
        side: source.side,
        amount
      };
    })
    .filter((row) => row.amount > 0);
};
const createRemainPlans = ({ sources, side, overAmount, reason }) => {
  let remaining = overAmount;
  const plans = [];
  for (const source of [...sources].reverse()) {
    if (remaining <= 0) break;
    if (source.side !== side) continue;
    if (!isSettlementSource(source.sourceType)) {
      throw new PaymentManagementCoreError(
        'REMAIN_FROM_REMAIN_FORBIDDEN',
        'remain을 기준으로 새 remain을 생성할 수 없습니다.'
      );
    }
    const amount = Math.min(source.amount, remaining);
    plans.push({
      sourceType: source.sourceType,
      sourceId: source.sourceId,
      amount,
      reason
    });
    remaining -= amount;
  }
  return plans;
};
async function previewPaymentMapping(input, executor = db) {
  const tolerance = Number.isFinite(input.tolerance) ? Number(input.tolerance) : DEFAULT_TOLERANCE;
  const leftRefs = input.left.map(normalizeSourceRef);
  const rightRefs = input.right.map(normalizeSourceRef);
  const groupId = input.groupId ?? null;
  const method = input.method;
  if (!leftRefs.length && !rightRefs.length) {
    throw new PaymentManagementCoreError('SOURCE_INVALID', '최소 1개 이상의 source가 필요합니다.');
  }
  if (method === 'auto' && input.createRemain) {
    throw new PaymentManagementCoreError(
      'AMOUNT_MISMATCH',
      '자동맵핑은 partial/remain 결과를 생성할 수 없습니다.'
    );
  }
  const sources = await fetchSourceSnapshots([...leftRefs, ...rightRefs], executor);
  const validationErrors = validateSourceSnapshots(sources, groupId);
  const leftSources = sources.filter((source) => source.side === 'left');
  const rightSources = sources.filter((source) => source.side === 'right');
  const totalLeft = leftSources.reduce((sum, source) => sum + source.amount, 0);
  const totalRight = rightSources.reduce((sum, source) => sum + source.amount, 0);
  const diff = totalLeft - totalRight;
  const absDiff = Math.abs(diff);
  const balanced = isAmountBalanced(totalLeft, totalRight, tolerance);
  const balancedAmount = balanced ? Math.max(totalLeft, totalRight) : Math.min(totalLeft, totalRight);
  const requiresRemain = !balanced && Boolean(input.createRemain);
  let mapRows;
  let remainRows = [];
  if (balanced) {
    mapRows = sources.map((source) => ({
      sourceType: source.sourceType,
      sourceId: source.sourceId,
      side: source.side,
      amount: source.amount
    }));
  } else if (input.createRemain) {
    mapRows = [
      ...allocateUsedAmounts(leftSources, balancedAmount),
      ...allocateUsedAmounts(rightSources, balancedAmount)
    ];
    remainRows =
      diff > 0
        ? createRemainPlans({ sources, side: 'left', overAmount: absDiff, reason: 'shortage' })
        : createRemainPlans({ sources, side: 'right', overAmount: absDiff, reason: 'overage' });
  } else {
    mapRows = sources.map((source) => ({
      sourceType: source.sourceType,
      sourceId: source.sourceId,
      side: source.side,
      amount: source.amount
    }));
  }
  const status = calculatePaymentStatus({
    hasMapRows: mapRows.length > 0,
    isBalanced: balanced || requiresRemain,
    method: requiresRemain ? 'manual' : method
  });
  if (method === 'auto' && status !== 'complete_auto') {
    validationErrors.push('자동맵핑은 총액이 일치하는 complete_auto 결과만 apply할 수 있습니다.');
  }
  return {
    groupId,
    method,
    status,
    canApply:
      validationErrors.length === 0 &&
      (balanced || Boolean(input.createRemain)) &&
      !(method === 'auto' && status !== 'complete_auto'),
    requiresRemain,
    tolerance,
    totals: {
      left: totalLeft,
      right: totalRight,
      diff,
      absDiff,
      balancedAmount
    },
    mapRows,
    remainRows,
    sources,
    validationErrors
  };
}
const insertMapRow = async (executor, groupId, row) => {
  if (row.sourceType === 'quote') {
    await executor.execute(sql`
      insert into dandorak_payment_order_map (group_id, quote_id, amount)
      values (${groupId}, ${row.sourceId}, ${row.amount})
    `);
    return;
  }
  if (row.sourceType === 'card') {
    await executor.execute(sql`
      insert into dandorak_payment_order_map (group_id, card_id, amount)
      values (${groupId}, ${row.sourceId}, ${row.amount})
    `);
    return;
  }
  if (row.sourceType === 'tax') {
    await executor.execute(sql`
      insert into dandorak_payment_order_map (group_id, tax_id, amount)
      values (${groupId}, ${row.sourceId}, ${row.amount})
    `);
    return;
  }
  await executor.execute(sql`
    insert into dandorak_payment_order_map (group_id, remain_id, amount)
    values (${groupId}, ${row.sourceId}, ${row.amount})
  `);
};
const createRemain = async (executor, plan) => {
  const insertResult = await executor.execute(sql`
    insert into settle_remained (source_table, source_id, amount, status)
    values (${plan.sourceType}, ${plan.sourceId}, ${plan.amount}, 'uncomplete')
  `);
  const remainId = readInsertId(insertResult);
  if (!remainId) {
    throw new PaymentManagementCoreError('GROUP_INVALID', 'remain 생성에 실패했습니다.', 500);
  }
  return remainId;
};
const deleteGroupRows = async (executor, groupId) => {
  await executor.execute(sql`delete from dandorak_payment_order_map where group_id = ${groupId}`);
};
const fetchGroupMappedSourceRefs = async (executor, groupId) => {
  const result = await executor.execute(sql`
    select quote_id, card_id, tax_id, remain_id
    from dandorak_payment_order_map
    where group_id = ${groupId}
  `);
  return toRows(result).flatMap((row) => {
    if (row.quote_id) return [{ sourceType: 'quote', sourceId: toNumber(row.quote_id) }];
    if (row.card_id) return [{ sourceType: 'card', sourceId: toNumber(row.card_id) }];
    if (row.tax_id) return [{ sourceType: 'tax', sourceId: toNumber(row.tax_id) }];
    if (row.remain_id) return [{ sourceType: 'remain', sourceId: toNumber(row.remain_id) }];
    return [];
  });
};
const fetchGroupMapRowsDetailed = async (executor, groupId) => {
  const result = await executor.execute(sql`
    select id, quote_id, card_id, tax_id, remain_id, amount
    from dandorak_payment_order_map
    where group_id = ${groupId}
  `);
  return toRows(result).map((row) => {
    const ref = row.quote_id
      ? { sourceType: 'quote', sourceId: toNumber(row.quote_id) }
      : row.card_id
        ? { sourceType: 'card', sourceId: toNumber(row.card_id) }
        : row.tax_id
          ? { sourceType: 'tax', sourceId: toNumber(row.tax_id) }
          : { sourceType: 'remain', sourceId: toNumber(row.remain_id) };
    return {
      id: toNumber(row.id),
      sourceKey: sourceKey(ref),
      sourceType: ref.sourceType,
      sourceId: ref.sourceId,
      amount: toNumber(row.amount)
    };
  });
};
const sourceKey = (source) => `${source.sourceType}:${source.sourceId}`;
const sourceRefSortKey = (source) => `${source.sourceType}:${source.sourceId}`;
const buildAutoPreviewKey = (payload) => createHash('sha256').update(JSON.stringify(payload)).digest('hex');
const sourceSnapshotFingerprint = (source) => ({
  sourceType: source.sourceType,
  sourceId: source.sourceId,
  side: source.side,
  amount: source.amount,
  status: source.status,
  groupId: source.groupId,
  mapId: source.mapId,
  isCancelled: source.isCancelled,
  date: source.date,
  time: source.time
});
const mappingPreviewFingerprint = (preview, plannedGroupId) => ({
  plannedGroupId,
  status: preview.status,
  totals: preview.totals,
  mapRows: [...preview.mapRows]
    .map((row) => ({
      sourceType: row.sourceType,
      sourceId: row.sourceId,
      side: row.side,
      amount: row.amount
    }))
    .sort((a, b) => sourceRefSortKey(a).localeCompare(sourceRefSortKey(b))),
  sources: [...preview.sources]
    .map(sourceSnapshotFingerprint)
    .sort((a, b) => sourceRefSortKey(a).localeCompare(sourceRefSortKey(b)))
});
const autoPreviewKeyForMapping = (preview, plannedGroupId) =>
  buildAutoPreviewKey(mappingPreviewFingerprint(preview, plannedGroupId));
const assertAutoPreviewKey = (expected, actual) => {
  if (!expected) {
    throw new PaymentManagementCoreError('PREVIEW_NOT_APPLICABLE', 'preview 이후에만 apply할 수 있습니다.');
  }
  if (expected !== actual) {
    throw new PaymentManagementCoreError(
      'PREVIEW_STALE',
      'preview 이후 source 상태가 변경되었습니다. 다시 계산해주세요.',
      409
    );
  }
};
const toSqlNumberList = (ids) =>
  sql.join(
    ids.map((id) => sql`${id}`),
    sql`, `
  );
const updateSourceStatusesBatch = async (executor, refs, status) => {
  const normalized = refs.map(normalizeSourceRef);
  const quoteIds = normalized.filter((ref) => ref.sourceType === 'quote').map((ref) => ref.sourceId);
  const cardIds = normalized.filter((ref) => ref.sourceType === 'card').map((ref) => ref.sourceId);
  const taxIds = normalized.filter((ref) => ref.sourceType === 'tax').map((ref) => ref.sourceId);
  const remainIds = normalized.filter((ref) => ref.sourceType === 'remain').map((ref) => ref.sourceId);
  if (quoteIds.length) {
    await executor.execute(
      sql`update dandorak_quote_header set status = ${status} where id in (${toSqlNumberList(quoteIds)})`
    );
  }
  if (cardIds.length) {
    await executor.execute(
      sql`update card_approval_details set status = ${status} where id in (${toSqlNumberList(cardIds)})`
    );
  }
  if (taxIds.length) {
    await executor.execute(
      sql`update tax_invoice_sales set status = ${status} where id in (${toSqlNumberList(taxIds)})`
    );
  }
  if (remainIds.length) {
    const remainStatus =
      status === 'complete_manual' || status === 'complete_auto' ? 'complete' : 'uncomplete';
    await executor.execute(
      sql`update settle_remained set status = ${remainStatus} where id in (${toSqlNumberList(remainIds)})`
    );
  }
};
const assertCompleteAutoMappingPreview = (preview) => {
  if (!preview.canApply || preview.status !== 'complete_auto') {
    throw new PaymentManagementCoreError(
      'PREVIEW_NOT_APPLICABLE',
      preview.validationErrors.join('\n') || 'complete_auto로 apply할 수 없습니다.',
      409
    );
  }
  if (preview.remainRows.length > 0 || preview.requiresRemain) {
    throw new PaymentManagementCoreError(
      'PREVIEW_NOT_APPLICABLE',
      '자동맵핑은 remain 결과를 생성할 수 없습니다.',
      409
    );
  }
  if (preview.totals.diff !== 0) {
    throw new PaymentManagementCoreError(
      'AMOUNT_MISMATCH',
      '총 금액이 맞지 않습니다. 잔여목록 맵핑 기능을 활용해주세요.'
    );
  }
};
const applyCompleteAutoMappingPreview = async (executor, preview, plannedGroupId) => {
  assertCompleteAutoMappingPreview(preview);
  const previousRefs = await fetchGroupMappedSourceRefs(executor, plannedGroupId);
  if (previousRefs.some((ref) => ref.sourceType === 'remain')) {
    throw new PaymentManagementCoreError(
      'PREVIEW_NOT_APPLICABLE',
      'remain이 포함된 기존 group은 자동맵핑으로 수정할 수 없습니다.',
      409
    );
  }
  if (previousRefs.length) {
    await deleteGroupRows(executor, plannedGroupId);
  }
  for (const row of preview.mapRows) {
    await insertMapRow(executor, plannedGroupId, row);
  }
  const nextSourceKeys = new Set(preview.sources.map(sourceKey));
  const removedRefs = previousRefs.filter((ref) => !nextSourceKeys.has(sourceKey(ref)));
  await updateSourceStatusesBatch(executor, preview.sources, 'complete_auto');
  await updateSourceStatusesBatch(executor, removedRefs, 'initial');
  return {
    appliedGroupId: plannedGroupId,
    insertedMapCount: preview.mapRows.length,
    removedMapCount: previousRefs.length,
    resetSourceCount: removedRefs.length
  };
};
const assertManualExpectedPreview = (expected, preview) => {
  if (!expected) {
    throw new PaymentManagementCoreError('PREVIEW_NOT_APPLICABLE', 'preview 이후에만 apply할 수 있습니다.');
  }
  const mismatched =
    expected.quoteTotal !== preview.totals.quote ||
    expected.paymentTotal !== preview.totals.payment ||
    expected.diff !== preview.totals.diff ||
    expected.expectedStatus !== preview.status;
  if (mismatched) {
    throw new PaymentManagementCoreError(
      'PREVIEW_STALE',
      'preview 이후 source 상태가 변경되었습니다. 다시 계산해주세요.',
      409
    );
  }
};
async function previewManualPaymentMapping(input, executor = db) {
  const groupId = input.groupId ?? null;
  const leftRefs = input.left.map(normalizeSourceRef);
  const rightRefs = input.right.map(normalizeSourceRef);
  assertUniqueSources([...leftRefs, ...rightRefs]);
  if (!groupId && leftRefs.length === 0 && rightRefs.length === 0) {
    throw new PaymentManagementCoreError('SOURCE_INVALID', '수기맵핑할 source 또는 group이 필요합니다.');
  }
  const sources = await fetchSourceSnapshots([...leftRefs, ...rightRefs], executor);
  const validationErrors = validateSourceSnapshots(sources, groupId);
  validationErrors.push(...validateEditableMappingStatuses(sources, groupId, 'manually mapped'));
  const existingGroupIds = [...new Set(sources.map((source) => source.groupId).filter((id) => id != null))];
  if (existingGroupIds.length > 1) {
    validationErrors.push('서로 다른 기존 group은 merge할 수 없습니다.');
  }
  if (groupId && existingGroupIds.some((existingGroupId) => existingGroupId !== groupId)) {
    validationErrors.push('선택 source가 현재 group이 아닌 다른 group에 속해 있습니다.');
  }
  if (!groupId && existingGroupIds.length > 0) {
    validationErrors.push('기존 group source는 해당 group을 선택한 뒤 수정해야 합니다.');
  }
  const remainCount = sources.filter((source) => source.sourceType === 'remain').length;
  if (remainCount > 1) {
    validationErrors.push('remain source끼리는 수기맵핑 group에 함께 포함할 수 없습니다.');
  }
  if (sources.length > 0 && sources.every((source) => source.sourceType === 'remain')) {
    validationErrors.push('remain만으로는 수기맵핑 group을 구성할 수 없습니다.');
  }
  const quoteTotal = sources
    .filter((source) => source.side === 'left')
    .reduce((sum, source) => sum + source.amount, 0);
  const paymentTotal = sources
    .filter((source) => source.side === 'right')
    .reduce((sum, source) => sum + source.amount, 0);
  const diff = quoteTotal - paymentTotal;
  const absDiff = Math.abs(diff);
  const balanced = isAmountBalanced(quoteTotal, paymentTotal, DEFAULT_TOLERANCE);
  const isGroupRemoval = Boolean(groupId) && sources.length === 0;
  const status = isGroupRemoval ? 'initial' : balanced ? 'complete_manual' : 'partially_complete';
  const mapRows = sources.map((source) => ({
    sourceType: source.sourceType,
    sourceId: source.sourceId,
    side: source.side,
    amount: source.amount
  }));
  return {
    plannedGroupId: groupId,
    status,
    canApply: validationErrors.length === 0,
    isGroupRemoval,
    totals: {
      quote: quoteTotal,
      payment: paymentTotal,
      diff,
      absDiff
    },
    mapRows,
    sources,
    validationErrors
  };
}
const sourceDateTimeSortValue = (source) =>
  `${source.date ?? '0000-00-00'} ${source.time ?? '00:00:00'} ${source.sourceType}:${String(source.sourceId).padStart(12, '0')}`;
const remainPreviewFingerprint = (preview) => ({
  plannedGroupId: preview.plannedGroupId,
  expectedStatus: preview.expectedStatus,
  totals: preview.totals,
  mapRows: [...preview.mapRows]
    .map((row) => ({
      sourceType: row.sourceType,
      sourceId: row.sourceId,
      side: row.side,
      amount: row.amount
    }))
    .sort((a, b) => sourceRefSortKey(a).localeCompare(sourceRefSortKey(b))),
  createdRemains: [...preview.createdRemains]
    .map((row) => ({
      sourceType: row.sourceType,
      sourceId: row.sourceId,
      amount: row.amount,
      reason: row.reason,
      expectedStatus: row.expectedStatus
    }))
    .sort((a, b) =>
      `${a.sourceType}:${a.sourceId}:${a.reason}`.localeCompare(`${b.sourceType}:${b.sourceId}:${b.reason}`)
    ),
  completedRemains: [...preview.completedRemains]
    .map((row) => ({
      remainId: row.remainId,
      amount: row.amount,
      sourceType: row.sourceType,
      expectedStatus: row.expectedStatus
    }))
    .sort((a, b) => a.remainId - b.remainId),
  sourceStatuses: [...preview.sourceStatuses]
    .map((row) => ({
      sourceType: row.sourceType,
      sourceId: row.sourceId,
      previousStatus: row.previousStatus,
      expectedStatus: row.expectedStatus
    }))
    .sort((a, b) => sourceRefSortKey(a).localeCompare(sourceRefSortKey(b))),
  sources: [...preview.sources]
    .map(sourceSnapshotFingerprint)
    .sort((a, b) => sourceRefSortKey(a).localeCompare(sourceRefSortKey(b)))
});
const remainPreviewKeyForMapping = (preview) => buildAutoPreviewKey(remainPreviewFingerprint(preview));
const pickLatestSettlementSource = (sources, side, allowedSourceTypes, errorMessage) => {
  const candidates = sources
    .filter((source) => source.side === side && allowedSourceTypes.includes(source.sourceType))
    .sort((a, b) => sourceDateTimeSortValue(a).localeCompare(sourceDateTimeSortValue(b)));
  const latest = candidates.at(-1);
  if (!latest || !isSettlementSource(latest.sourceType)) {
    throw new PaymentManagementCoreError('REMAIN_FROM_REMAIN_FORBIDDEN', errorMessage);
  }
  return latest;
};
function buildRemainMappingLifecyclePreview({ groupId, sources }) {
  const validationErrors = validateSourceSnapshots(sources, groupId);
  validationErrors.push(...validateEditableMappingStatuses(sources, groupId, 'remain-mapped'));
  const existingGroupIds = [...new Set(sources.map((source) => source.groupId).filter((id) => id != null))];
  if (existingGroupIds.length > 1) {
    validationErrors.push('서로 다른 기존 group은 remain lifecycle preview에서 merge할 수 없습니다.');
  }
  if (groupId && existingGroupIds.some((existingGroupId) => existingGroupId !== groupId)) {
    validationErrors.push('선택 source가 현재 group이 아닌 다른 group에 속해 있습니다.');
  }
  if (!groupId && existingGroupIds.length > 0) {
    validationErrors.push('기존 group source는 해당 group을 선택한 뒤 수정해야 합니다.');
  }
  if (sources.length > 0 && sources.every((source) => source.sourceType === 'remain')) {
    validationErrors.push('remain만으로는 새 remain 생성/소진 preview를 만들 수 없습니다.');
  }
  const quoteTotal = sources
    .filter((source) => source.side === 'left')
    .reduce((sum, source) => sum + source.amount, 0);
  const paymentTotal = sources
    .filter((source) => source.side === 'right')
    .reduce((sum, source) => sum + source.amount, 0);
  const diff = quoteTotal - paymentTotal;
  const absDiff = Math.abs(diff);
  const createdRemains = [];
  if (absDiff > 0 && sources.length > 0) {
    try {
      const source =
        diff > 0
          ? pickLatestSettlementSource(
              sources,
              'left',
              ['quote'],
              '부족분 remain은 remain이 아닌 quote source에서만 생성할 수 있습니다.'
            )
          : pickLatestSettlementSource(
              sources,
              'right',
              ['card', 'tax'],
              '초과분 remain은 remain이 아닌 마지막 payment(card/tax) source에서만 생성할 수 있습니다.'
            );
      createdRemains.push({
        sourceType: source.sourceType,
        sourceId: source.sourceId,
        amount: absDiff,
        reason: diff > 0 ? 'shortage' : 'overage',
        expectedStatus: 'uncomplete'
      });
    } catch (error) {
      if (error instanceof PaymentManagementCoreError) validationErrors.push(error.message);
      else throw error;
    }
  }
  const completedRemains = sources
    .filter((source) => source.sourceType === 'remain')
    .map((source) => ({
      remainId: source.sourceId,
      amount: source.amount,
      sourceType: source.remainSourceType,
      expectedStatus: 'complete'
    }));
  const mapRows = sources.map((source) => ({
    sourceType: source.sourceType,
    sourceId: source.sourceId,
    side: source.side,
    amount: source.amount
  }));
  const sourceStatuses = sources.map((source) => ({
    sourceType: source.sourceType,
    sourceId: source.sourceId,
    previousStatus:
      source.sourceType === 'remain'
        ? source.status === 'complete_manual'
          ? 'complete'
          : 'uncomplete'
        : source.status,
    expectedStatus: source.sourceType === 'remain' ? 'complete' : 'complete_manual'
  }));
  const previewWithoutKey = {
    plannedGroupId: groupId,
    expectedStatus: sources.length > 0 ? 'complete_manual' : 'initial',
    canApply: validationErrors.length === 0 && sources.length > 0,
    applyImplemented: true,
    totals: {
      quote: quoteTotal,
      payment: paymentTotal,
      diff,
      absDiff,
      finalDiff: createdRemains.length ? 0 : diff
    },
    mapRows,
    sources,
    createdRemains,
    completedRemains,
    sourceStatuses,
    validationErrors
  };
  return {
    previewKey: remainPreviewKeyForMapping(previewWithoutKey),
    ...previewWithoutKey
  };
}
async function previewRemainPaymentMapping(input, executor = db) {
  const groupId = input.groupId ?? null;
  const leftRefs = input.left.map(normalizeSourceRef);
  const rightRefs = input.right.map(normalizeSourceRef);
  assertUniqueSources([...leftRefs, ...rightRefs]);
  if (!groupId && leftRefs.length === 0 && rightRefs.length === 0) {
    throw new PaymentManagementCoreError('SOURCE_INVALID', '잔여목록맵핑할 source 또는 group이 필요합니다.');
  }
  const sources = await fetchSourceSnapshots([...leftRefs, ...rightRefs], executor);
  return buildRemainMappingLifecyclePreview({ groupId, sources });
}
async function applyRemainPaymentMapping(input) {
  return db.transaction(async (tx) => {
    const executor = tx;
    const mode = input.mode === 'complete' ? 'complete' : 'temporary';
    const masterRemainId = Number(input.masterRemainId ?? 0);
    if (!Number.isInteger(masterRemainId) || masterRemainId <= 0) {
      throw new PaymentManagementCoreError('SOURCE_INVALID', 'masterRemainId가 필요합니다.');
    }
    const memo = input.memo == null ? null : String(input.memo).trim();
    if (memo != null && memo.length > 255) {
      throw new PaymentManagementCoreError('SOURCE_INVALID', 'memo는 255자 이하여야 합니다.');
    }
    const masterRows = toRows(
      await executor.execute(sql`
      select id, source_table, source_id, amount, status, memo from settle_remained where id = ${masterRemainId}
    `)
    );
    const master = masterRows[0];
    if (!master || String(master.status) !== 'uncomplete') {
      throw new PaymentManagementCoreError(
        'SOURCE_NOT_FOUND',
        'uncomplete master remain을 찾을 수 없습니다.',
        404
      );
    }
    await executor.execute(sql`update settle_remained set memo = ${memo} where id = ${masterRemainId}`);
    const preview = await previewRemainPaymentMapping(input, executor);
    assertAutoPreviewKey(input.previewKey, preview.previewKey);
    if (!preview.canApply) {
      throw new PaymentManagementCoreError(
        'PREVIEW_NOT_APPLICABLE',
        preview.validationErrors.join('\n') || '잔여목록맵핑을 apply할 수 없습니다.',
        409
      );
    }
    if (mode === 'complete' && preview.totals.diff !== 0 && !memo) {
      throw new PaymentManagementCoreError(
        'PREVIEW_NOT_APPLICABLE',
        '잔여 금액이 0원이 아닙니다. 강제 완료처리를 위해서는 메모를 입력해야 합니다.',
        409
      );
    }
    const existingGroup = toRows(
      await executor.execute(sql`
      select group_id from dandorak_payment_order_map where remain_id = ${masterRemainId} and group_id is not null order by id desc limit 1
    `)
    )[0];
    const appliedGroupId =
      input.groupId ?? toNullableNumber(existingGroup?.group_id) ?? (await getNextPaymentGroupId(executor));
    if (!Number.isInteger(appliedGroupId) || appliedGroupId <= 0) {
      throw new PaymentManagementCoreError(
        'GROUP_INVALID',
        '잔여목록맵핑 group_id를 결정하지 못했습니다.',
        500
      );
    }
    const previousRefs = await fetchGroupMappedSourceRefs(executor, appliedGroupId);
    if (previousRefs.length) {
      await deleteGroupRows(executor, appliedGroupId);
    }
    for (const row of preview.mapRows) {
      await insertMapRow(executor, appliedGroupId, row);
    }
    const createdRemainIds =
      mode === 'complete'
        ? await Promise.all(
            preview.createdRemains.map((plan) =>
              createRemain(executor, {
                sourceType: plan.sourceType,
                sourceId: plan.sourceId,
                amount: plan.amount,
                reason: plan.reason
              })
            )
          )
        : [];
    const nextSourceKeys = new Set(preview.sources.map(sourceKey));
    const removedRefs = previousRefs.filter((ref) => !nextSourceKeys.has(sourceKey(ref)));
    await updateSourceStatusesBatch(
      executor,
      preview.sources,
      mode === 'temporary' ? 'partially_complete' : 'complete_manual'
    );
    await updateSourceStatusesBatch(executor, removedRefs, 'initial');
    return {
      ...preview,
      plannedGroupId: appliedGroupId,
      appliedGroupId,
      insertedMapCount: preview.mapRows.length,
      deletedMapCount: previousRefs.length,
      resetSourceCount: removedRefs.length,
      createdRemainIds,
      completedRemainIds:
        mode === 'complete' ? preview.completedRemains.map((remain) => remain.remainId) : [],
      updatedMemo: memo
    };
  });
}
async function forceCompleteRemain(input) {
  return db.transaction(async (tx) => {
    const executor = tx;
    const remainId = Number(input.remainId ?? 0);
    if (!Number.isInteger(remainId) || remainId <= 0) {
      throw new PaymentManagementCoreError('SOURCE_INVALID', 'remainId가 필요합니다.');
    }
    const memo = String(input.memo ?? '').trim();
    if (!memo) throw new PaymentManagementCoreError('SOURCE_INVALID', '메모를 반드시 입력해주세요.');
    if (memo.length > 255)
      throw new PaymentManagementCoreError('SOURCE_INVALID', 'memo는 255자 이하여야 합니다.');
    const rows = toRows(
      await executor.execute(sql`select id, status from settle_remained where id = ${remainId}`)
    );
    const row = rows[0];
    if (!row) throw new PaymentManagementCoreError('SOURCE_NOT_FOUND', 'remain을 찾을 수 없습니다.', 404);
    if (String(row.status) !== 'uncomplete') {
      throw new PaymentManagementCoreError('PREVIEW_NOT_APPLICABLE', '이미 처리된 remain입니다.', 409);
    }
    await executor.execute(
      sql`update settle_remained set status = 'complete', memo = ${memo}, updated_at = now() where id = ${remainId} and status = 'uncomplete'`
    );
    return { remainId, status: 'complete' };
  });
}
async function applyManualPaymentMapping(input) {
  return db.transaction(async (tx) => {
    const executor = tx;
    const preview = await previewManualPaymentMapping(input, executor);
    assertManualExpectedPreview(input.expectedPreview, preview);
    if (!preview.canApply) {
      throw new PaymentManagementCoreError(
        'PREVIEW_NOT_APPLICABLE',
        preview.validationErrors.join('\n') || '수기맵핑을 apply할 수 없습니다.',
        409
      );
    }
    const appliedGroupId = preview.isGroupRemoval
      ? (input.groupId ?? null)
      : (input.groupId ?? (await getNextPaymentGroupId(executor)));
    if (!appliedGroupId) {
      throw new PaymentManagementCoreError('GROUP_INVALID', '수기맵핑 group_id를 결정하지 못했습니다.', 500);
    }
    const previousRefs = await fetchGroupMappedSourceRefs(executor, appliedGroupId);
    if (previousRefs.length) {
      await deleteGroupRows(executor, appliedGroupId);
    }
    if (!preview.isGroupRemoval) {
      for (const row of preview.mapRows) {
        await insertMapRow(executor, appliedGroupId, row);
      }
    }
    const nextSourceKeys = new Set(preview.sources.map(sourceKey));
    const removedRefs = previousRefs.filter((ref) => !nextSourceKeys.has(sourceKey(ref)));
    if (!preview.isGroupRemoval) {
      await updateSourceStatusesBatch(executor, preview.sources, preview.status);
    }
    await updateSourceStatusesBatch(executor, removedRefs, 'initial');
    return {
      ...preview,
      plannedGroupId: appliedGroupId,
      appliedGroupId,
      insertedMapCount: preview.isGroupRemoval ? 0 : preview.mapRows.length,
      deletedMapCount: previousRefs.length,
      resetSourceCount: removedRefs.length
    };
  });
}
async function fetchManualMappingSources({ from, to, executor = db } = {}) {
  const defaults = defaultAutoMappingRange();
  const fromDate = normalizeDateFilter(from) ?? defaults.from;
  const toDate = normalizeDateFilter(to) ?? defaults.to;
  const toExclusiveDate = new Date(`${toDate}T00:00:00.000Z`);
  toExclusiveDate.setUTCDate(toExclusiveDate.getUTCDate() + 1);
  const toExclusive = toExclusiveDate.toISOString().slice(0, 10);
  const quoteDateRange = kstAutoDateRangeToUtc(fromDate, toDate);
  const leftQuoteRows = toRows(
    await executor.execute(sql`
    select
      'left' as side_key, 'quote' as source_type, 'quote' as source_table, q.id as source_id,
      coalesce(q.final_amount, 0) as amount,
      date_format(convert_tz(oh.order_date, '+00:00', '+09:00'), '%Y-%m-%d') as row_date,
      date_format(convert_tz(oh.order_date, '+00:00', '+09:00'), '%H:%i:%s') as row_time,
      coalesce(q.client_name, q.title, oh.title, concat('Q-', q.id)) as label,
      oh.phone as row_phone,
      coalesce(oh.title, q.title, q.client_name) as row_order_title,
      lower(q.status) as row_status,
      m.group_id,
      m.id as map_id
    from dandorak_quote_header q
    inner join dandorak_order_header oh on oh.id = q.order_header_id
    left join dandorak_payment_order_map m on m.quote_id = q.id
    where lower(q.status) in ('initial', 'partially_complete')
      and coalesce(oh.cancel_yn, 0) = 0
      and oh.order_date >= ${quoteDateRange.fromUtc}
      and oh.order_date < ${quoteDateRange.toUtcExclusive}
  `)
  );
  const leftRemainRows = toRows(
    await executor.execute(sql`
    select
      'left' as side_key, 'remain' as source_type, 'quote' as source_table, r.id as source_id,
      coalesce(r.amount, 0) as amount, null as row_time,
      date_format(r.created_at, '%Y-%m-%d') as row_date,
      coalesce(oh.title, q.title, q.client_name, concat('REMAIN-QUOTE-', r.id)) as label,
      oh.phone as row_phone,
      coalesce(oh.title, q.title, q.client_name) as row_order_title,
      r.status as row_status,
      m.group_id,
      m.id as map_id
    from settle_remained r
    left join dandorak_quote_header q on q.id = r.source_id
    left join dandorak_order_header oh on oh.id = q.order_header_id
    left join dandorak_payment_order_map m on m.remain_id = r.id
    where r.source_table = 'quote'
      and r.status = 'uncomplete'
      and date(r.created_at) between ${fromDate} and ${toDate}
  `)
  );
  const rightCardRows = toRows(
    await executor.execute(sql`
    select
      'right' as side_key, 'card' as source_type, 'card' as source_table, c.id as source_id,
      coalesce(c.approval_amount, 0) as amount,
      date_format(c.transaction_date, '%Y-%m-%d') as row_date,
      date_format(c.transaction_time, '%H:%i:%s') as row_time,
      coalesce(c.card_company, concat('CARD-', c.id)) as label,
      lower(c.status) as row_status,
      m.group_id,
      m.id as map_id
    from card_approval_details c
    left join dandorak_payment_order_map m on m.card_id = c.id
    where lower(c.status) in ('initial', 'partially_complete')
      and coalesce(c.cancel_yn, 0) = 0
      and c.transaction_date >= ${fromDate}
      and c.transaction_date < ${toExclusive}
  `)
  );
  const rightTaxRows = toRows(
    await executor.execute(sql`
    select
      'right' as side_key, 'tax' as source_type, 'tax' as source_table, t.id as source_id,
      t.total_amount as amount,
      date_format(coalesce(t.issue_date, t.write_date, t.transmit_date, date(t.created_at)), '%Y-%m-%d') as row_date,
      null as row_time,
      coalesce(t.customer_company_name, concat('TAX-', t.id)) as label,
      lower(t.status) as row_status,
      m.group_id,
      m.id as map_id
    from tax_invoice_sales t
    left join dandorak_payment_order_map m on m.tax_id = t.id
    where lower(t.status) in ('initial', 'partially_complete')
      and coalesce(t.cancel_yn, 0) = 0
      and coalesce(t.issue_date, t.write_date, t.transmit_date, date(t.created_at)) >= ${fromDate}
      and coalesce(t.issue_date, t.write_date, t.transmit_date, date(t.created_at)) < ${toExclusive}
  `)
  );
  const rightRemainRows = toRows(
    await executor.execute(sql`
    select
      'right' as side_key, 'remain' as source_type, r.source_table as source_table, r.id as source_id,
      coalesce(r.amount, 0) as amount, null as row_time,
      date_format(r.created_at, '%Y-%m-%d') as row_date,
      case
        when r.source_table = 'tax' then coalesce(t.customer_company_name, t.supplier_company_name, t.approval_no, concat('remain-tax-', r.source_id))
        when r.source_table = 'card' then coalesce(c.card_company, c.affiliate_card_company, c.approval_no, concat('remain-card-', r.source_id))
        else concat('remain-', r.source_table, '-', r.source_id)
      end as label,
      r.status as row_status,
      m.group_id,
      m.id as map_id
    from settle_remained r
    left join tax_invoice_sales t on r.source_table = 'tax' and t.id = r.source_id
    left join card_approval_details c on r.source_table = 'card' and c.id = r.source_id
    left join dandorak_payment_order_map m on m.remain_id = r.id
    where r.source_table in ('card', 'tax')
      and r.status = 'uncomplete'
      and r.created_at >= ${`${fromDate} 00:00:00`}
      and r.created_at < ${`${toExclusive} 00:00:00`}
  `)
  );
  const mapRow = (row, side) => {
    const groupId = toNullableNumber(row.group_id);
    const status = String(row.row_status);
    const selectable = groupId == null;
    const sourceType = String(row.source_type);
    const amount = sourceType === 'tax' ? toNullableNumber(row.amount) : toNumber(row.amount);
    if (sourceType === 'tax' && (amount === null || Number.isNaN(amount))) {
      throw new PaymentManagementCoreError(
        'SOURCE_INVALID',
        `세금계산서 금액(total_amount) 누락: source_id=${toNumber(row.source_id)}`,
        400
      );
    }
    return {
      side,
      sourceKey: `${sourceType}:${toNumber(row.source_id)}`,
      sourceType,
      sourceTable: String(row.source_table),
      sourceId: toNumber(row.source_id),
      amount,
      occurredAt: formatOccurredAt(row.row_date, row.row_time),
      label: String(row.label ?? `${String(row.source_type)}-${toNumber(row.source_id)}`),
      status,
      statusLabel: manualStatusLabel(status),
      groupId,
      selectable,
      disabledReason: selectable ? null : '이미 다른 group에 속해 있습니다.',
      phone: row.row_phone == null ? null : String(row.row_phone),
      orderTitle: row.row_order_title == null ? null : String(row.row_order_title)
    };
  };
  return {
    from: fromDate,
    to: toDate,
    leftRows: [...leftQuoteRows, ...leftRemainRows].map((row) => mapRow(row, 'left')),
    rightRows: [...rightCardRows, ...rightTaxRows, ...rightRemainRows].map((row) => mapRow(row, 'right'))
  };
}
async function fetchRemainMappingSources({ from, to, selectedRemainId, executor = db } = {}) {
  const defaults = defaultAutoMappingRange();
  const fromDate = normalizeDateFilter(from) ?? defaults.from;
  const toDate = normalizeDateFilter(to) ?? defaults.to;
  const toExclusiveDate = new Date(`${toDate}T00:00:00.000Z`);
  toExclusiveDate.setUTCDate(toExclusiveDate.getUTCDate() + 1);
  const toExclusive = toExclusiveDate.toISOString().slice(0, 10);
  const quoteDateRange = kstAutoDateRangeToUtc(fromDate, toDate);
  const leftRows = toRows(
    await executor.execute(sql`
    select
      'left' as side_key, 'remain' as source_type, r.source_table as source_table, r.id as source_id,
      r.source_table as original_source_table, r.source_id as original_source_id,
      r.memo as remain_memo,
      r.amount as amount,
      date_format(r.created_at, '%Y-%m-%d') as row_date,
      null as row_time,
      case
        when r.source_table = 'quote' then coalesce(concat_ws(' ', oh.phone, oh.title), q.title, q.client_name, concat('Q-', r.id))
        when r.source_table = 'card' then coalesce(c.card_company, c.affiliate_card_company, c.approval_no, concat('C-', r.id))
        when r.source_table = 'tax' then coalesce(t.customer_company_name, t.supplier_company_name, t.approval_no, concat('T-', r.id))
        else concat('REMAIN-', r.id)
      end as label,
      r.status as row_status,
      m.group_id
    from settle_remained r
    left join dandorak_quote_header q on r.source_table = 'quote' and q.id = r.source_id
    left join dandorak_order_header oh on oh.id = q.order_header_id
    left join card_approval_details c on r.source_table = 'card' and c.id = r.source_id
    left join tax_invoice_sales t on r.source_table = 'tax' and t.id = r.source_id
    left join dandorak_payment_order_map m on m.remain_id = r.id
    where r.status = 'uncomplete'
      and r.created_at >= ${`${fromDate} 00:00:00`}
      and r.created_at < ${`${toExclusive} 00:00:00`}
    order by r.created_at desc, r.id desc
  `)
  ).map((row) => ({
    side: 'left',
    sourceKey: `remain:${toNumber(row.source_id)}`,
    sourceType: 'remain',
    sourceTable: String(row.source_table),
    sourceId: toNumber(row.source_id),
    originalSourceTable: String(row.original_source_table),
    originalSourceId: toNullableNumber(row.original_source_id),
    memo: row.remain_memo == null ? null : String(row.remain_memo),
    amount: toNumber(row.amount),
    occurredAt: formatOccurredAt(row.row_date, row.row_time),
    label: String(row.label ?? ''),
    status: 'uncomplete',
    statusLabel: manualStatusLabel('uncomplete'),
    groupId: toNullableNumber(row.group_id),
    selectable: true,
    disabledReason: null
  }));
  if (!selectedRemainId) {
    return { from: fromDate, to: toDate, leftRows, rightRows: [] };
  }
  const selected = leftRows.find((row) => row.sourceId === selectedRemainId);
  if (!selected) return { from: fromDate, to: toDate, leftRows, rightRows: [] };
  const rightRowsRaw =
    selected.sourceTable === 'quote'
      ? [
          ...toRows(
            await executor.execute(sql`
        select 'right' as side_key, 'card' as source_type, 'card' as source_table, c.id as source_id,
          coalesce(c.approval_amount, 0) as amount, date_format(c.transaction_date, '%Y-%m-%d') as row_date, date_format(c.transaction_time, '%H:%i:%s') as row_time,
          coalesce(c.card_company, c.affiliate_card_company, c.approval_no, concat('C-', c.id)) as label, lower(c.status) as row_status, m.group_id
        from card_approval_details c left join dandorak_payment_order_map m on m.card_id = c.id
        where lower(c.status) in ('initial', 'partially_complete') and coalesce(c.cancel_yn, 0) = 0
          and c.transaction_date >= ${fromDate} and c.transaction_date < ${toExclusive}
      `)
          ),
          ...toRows(
            await executor.execute(sql`
        select 'right' as side_key, 'tax' as source_type, 'tax' as source_table, t.id as source_id,
          t.total_amount as amount, date_format(coalesce(t.issue_date, t.write_date, t.transmit_date, date(t.created_at)), '%Y-%m-%d') as row_date, null as row_time,
          coalesce(t.customer_company_name, t.supplier_company_name, t.approval_no, concat('T-', t.id)) as label, lower(t.status) as row_status, m.group_id
        from tax_invoice_sales t left join dandorak_payment_order_map m on m.tax_id = t.id
        where lower(t.status) in ('initial', 'partially_complete') and coalesce(t.cancel_yn, 0) = 0
          and coalesce(t.issue_date, t.write_date, t.transmit_date, date(t.created_at)) >= ${fromDate}
          and coalesce(t.issue_date, t.write_date, t.transmit_date, date(t.created_at)) < ${toExclusive}
      `)
          ),
          ...toRows(
            await executor.execute(sql`
        select 'right' as side_key, 'remain' as source_type, r.source_table as source_table, r.id as source_id,
          r.source_table as original_source_table, r.source_id as original_source_id, r.memo as remain_memo,
          r.amount as amount, date_format(r.created_at, '%Y-%m-%d') as row_date, null as row_time,
          case when r.source_table='card' then coalesce(c.card_company,c.affiliate_card_company,c.approval_no,concat('C-', r.id))
               when r.source_table='tax' then coalesce(t.customer_company_name,t.supplier_company_name,t.approval_no,concat('T-', r.id))
               else concat('R-', r.id) end as label,
          r.status as row_status, m.group_id
        from settle_remained r
        left join card_approval_details c on r.source_table='card' and c.id=r.source_id
        left join tax_invoice_sales t on r.source_table='tax' and t.id=r.source_id
        left join dandorak_payment_order_map m on m.remain_id=r.id
        where r.status='uncomplete' and r.source_table in ('card','tax')
          and r.created_at >= ${`${fromDate} 00:00:00`} and r.created_at < ${`${toExclusive} 00:00:00`}
      `)
          )
        ]
      : [
          ...toRows(
            await executor.execute(sql`
        select 'right' as side_key, 'quote' as source_type, 'quote' as source_table, q.id as source_id,
          q.final_amount as amount, date_format(convert_tz(oh.order_date, '+00:00', '+09:00'), '%Y-%m-%d') as row_date, date_format(convert_tz(oh.order_date, '+00:00', '+09:00'), '%H:%i:%s') as row_time,
          coalesce(concat_ws(' ', oh.phone, oh.title), q.title, q.client_name, concat('Q-', q.id)) as label, lower(q.status) as row_status, m.group_id
        from dandorak_quote_header q inner join dandorak_order_header oh on oh.id=q.order_header_id
        left join dandorak_payment_order_map m on m.quote_id=q.id
        where lower(q.status) in ('initial', 'partially_complete') and coalesce(oh.cancel_yn,0)=0
          and oh.order_date >= ${quoteDateRange.fromUtc} and oh.order_date < ${quoteDateRange.toUtcExclusive}
      `)
          ),
          ...toRows(
            await executor.execute(sql`
        select 'right' as side_key, 'remain' as source_type, 'quote' as source_table, r.id as source_id,
          r.source_table as original_source_table, r.source_id as original_source_id, r.memo as remain_memo,
          r.amount as amount, date_format(r.created_at, '%Y-%m-%d') as row_date, null as row_time,
          coalesce(concat_ws(' ', oh.phone, oh.title), q.title, q.client_name, concat('Q-', r.id)) as label,
          r.status as row_status, m.group_id
        from settle_remained r left join dandorak_quote_header q on q.id=r.source_id left join dandorak_order_header oh on oh.id=q.order_header_id
        left join dandorak_payment_order_map m on m.remain_id=r.id
        where r.status='uncomplete' and r.source_table='quote'
          and r.created_at >= ${`${fromDate} 00:00:00`} and r.created_at < ${`${toExclusive} 00:00:00`}
      `)
          )
        ];
  const rightRows = rightRowsRaw.map((row) => ({
    side: 'right',
    sourceKey: `${String(row.source_type)}:${toNumber(row.source_id)}`,
    sourceType: String(row.source_type),
    sourceTable: String(row.source_table),
    sourceId: toNumber(row.source_id),
    originalSourceTable: row.original_source_table ? String(row.original_source_table) : void 0,
    originalSourceId: row.original_source_id == null ? void 0 : toNullableNumber(row.original_source_id),
    memo: row.remain_memo == null ? void 0 : String(row.remain_memo),
    amount: toNumber(row.amount),
    occurredAt: formatOccurredAt(row.row_date, row.row_time),
    label: String(row.label ?? ''),
    status: String(row.row_status),
    statusLabel: manualStatusLabel(String(row.row_status)),
    groupId: toNullableNumber(row.group_id),
    selectable: true,
    disabledReason: null
  }));
  return { from: fromDate, to: toDate, leftRows, rightRows };
}
async function loadManualMappingWorkingGroup({ sourceType, sourceTable, sourceId, executor = db }) {
  const normalized = normalizeSourceRef({ sourceType, sourceId });
  const snapshots = await fetchSourceSnapshots([normalized], executor);
  const master = snapshots[0];
  if (!master) throw new PaymentManagementCoreError('SOURCE_NOT_FOUND', 'source를 찾을 수 없습니다.', 404);
  const targetGroupId = master.groupId ?? null;
  if (!targetGroupId) {
    return {
      groupId: null,
      rows: [
        {
          side: master.side,
          sourceKey: `${master.sourceType}:${master.sourceId}`,
          sourceType: master.sourceType,
          sourceTable:
            master.sourceType === 'remain' ? (master.remainSourceType ?? 'quote') : master.sourceType,
          sourceId: master.sourceId,
          amount: master.amount,
          occurredAt: formatOccurredAt(master.date, master.time),
          label: `${master.sourceType.toUpperCase()}-${master.sourceId}`,
          status:
            master.sourceType === 'remain'
              ? master.status === 'complete_manual'
                ? 'complete'
                : 'uncomplete'
              : master.status,
          statusLabel: manualStatusLabel(
            master.sourceType === 'remain'
              ? master.status === 'complete_manual'
                ? 'complete'
                : 'uncomplete'
              : master.status
          ),
          groupId: null,
          selectable: true,
          disabledReason: null,
          role: 'master',
          canDelete: false
        }
      ]
    };
  }
  const refs = await fetchGroupMappedSourceRefs(executor, targetGroupId);
  const groupSources = await fetchSourceSnapshots(refs, executor);
  return {
    groupId: targetGroupId,
    rows: groupSources.map((source, idx) => ({
      side: source.side,
      sourceKey: `${source.sourceType}:${source.sourceId}`,
      sourceType: source.sourceType,
      sourceTable: source.sourceType === 'remain' ? (source.remainSourceType ?? 'quote') : source.sourceType,
      sourceId: source.sourceId,
      amount: source.amount,
      occurredAt: formatOccurredAt(source.date, source.time),
      label: `${source.sourceType.toUpperCase()}-${source.sourceId}`,
      status:
        source.sourceType === 'remain'
          ? source.status === 'complete_manual'
            ? 'complete'
            : 'uncomplete'
          : source.status,
      statusLabel: manualStatusLabel(
        source.sourceType === 'remain'
          ? source.status === 'complete_manual'
            ? 'complete'
            : 'uncomplete'
          : source.status
      ),
      groupId: source.groupId,
      selectable: true,
      disabledReason: null,
      role: idx === 0 ? 'master' : 'sub',
      canDelete: idx !== 0
    }))
  };
}
const toSourceRefFromWorkingRow = (row) =>
  normalizeSourceRef({ sourceType: row.sourceType, sourceId: row.sourceId });
const validateManualWriteInput = (input) => {
  if (!input.rows.length)
    throw new PaymentManagementCoreError('SOURCE_INVALID', '작업 rows가 비어 있습니다.');
  const masterRows = input.rows.filter((row) => row.role === 'master');
  if (masterRows.length !== 1)
    throw new PaymentManagementCoreError('SOURCE_INVALID', 'master row는 정확히 1건이어야 합니다.');
  if (masterRows[0].sourceKey !== input.masterSourceKey)
    throw new PaymentManagementCoreError(
      'SOURCE_INVALID',
      'masterSourceKey와 master row가 일치하지 않습니다.'
    );
  if (masterRows[0].side !== input.masterSide)
    throw new PaymentManagementCoreError(
      'SOURCE_INVALID',
      'masterSide와 master row side가 일치하지 않습니다.'
    );
  const keySet = new Set();
  input.rows.forEach((row) => {
    if (keySet.has(row.sourceKey))
      throw new PaymentManagementCoreError('SOURCE_INVALID', '동일 source가 중복되었습니다.');
    keySet.add(row.sourceKey);
  });
};
const resolveLatestSourceForRemain = async (sources, side, allowed, executor) => {
  const direct = sources
    .filter((source) => source.side === side && allowed.includes(source.sourceType))
    .sort((a, b) => sourceDateTimeSortValue(a).localeCompare(sourceDateTimeSortValue(b)));
  const directLatest = direct.at(-1);
  if (directLatest && isSettlementSource(directLatest.sourceType)) return directLatest;
  const traced = [];
  for (const row of sources.filter((source) => source.side === side && source.sourceType === 'remain')) {
    if (!row.remainSourceType || !allowed.includes(row.remainSourceType)) continue;
    const originLinkResult = await executor.execute(
      sql`select source_table, source_id from settle_remained where id = ${row.sourceId}`
    );
    const originLink = toRows(originLinkResult)[0];
    const originSourceType = String(originLink?.source_table ?? '');
    const originSourceId = toNumber(originLink?.source_id);
    if (!allowed.includes(originSourceType) || originSourceId <= 0) continue;
    const [origin] = await fetchSourceSnapshots(
      [{ sourceType: originSourceType, sourceId: originSourceId }],
      executor
    );
    if (origin) traced.push(origin);
  }
  const tracedLatest = traced
    .sort((a, b) => sourceDateTimeSortValue(a).localeCompare(sourceDateTimeSortValue(b)))
    .at(-1);
  if (tracedLatest && isSettlementSource(tracedLatest.sourceType)) return tracedLatest;
  throw new PaymentManagementCoreError(
    'REMAIN_FROM_REMAIN_FORBIDDEN',
    side === 'left'
      ? '차액 remain을 생성할 원천 주문 source를 찾을 수 없습니다.'
      : '차액 remain을 생성할 원천 결제 source를 찾을 수 없습니다.'
  );
};
async function persistManualRows({ tx, groupId, desiredRows, mode, previousRefs, masterSourceKey }) {
  const existingRows = await fetchGroupMapRowsDetailed(tx, groupId);
  const existingByKey = new Map(existingRows.map((row) => [row.sourceKey, row]));
  const desiredByKey = new Map(desiredRows.map((source) => [sourceKey(source), source]));
  const isMasterOnlyDissolve =
    mode === 'temporary' && desiredRows.length === 1 && sourceKey(desiredRows[0]) === masterSourceKey;
  if (isMasterOnlyDissolve) {
    await tx.execute(sql`delete from dandorak_payment_order_map where group_id = ${groupId}`);
    await updateSourceStatusesBatch(tx, previousRefs, 'initial');
    return;
  }
  for (const row of existingRows) {
    if (!desiredByKey.has(row.sourceKey)) {
      if (row.sourceKey === masterSourceKey) {
        throw new PaymentManagementCoreError('SOURCE_INVALID', 'master row는 삭제할 수 없습니다.');
      }
      if (row.sourceType === 'quote') {
        await tx.execute(
          sql`delete from dandorak_payment_order_map where group_id = ${groupId} and quote_id = ${row.sourceId}`
        );
      } else if (row.sourceType === 'card') {
        await tx.execute(
          sql`delete from dandorak_payment_order_map where group_id = ${groupId} and card_id = ${row.sourceId}`
        );
      } else if (row.sourceType === 'tax') {
        await tx.execute(
          sql`delete from dandorak_payment_order_map where group_id = ${groupId} and tax_id = ${row.sourceId}`
        );
      } else {
        await tx.execute(
          sql`delete from dandorak_payment_order_map where group_id = ${groupId} and remain_id = ${row.sourceId}`
        );
      }
    }
  }
  for (const source of desiredRows) {
    const key = sourceKey(source);
    const existing = existingByKey.get(key);
    if (!existing) {
      await insertMapRow(tx, groupId, {
        sourceType: source.sourceType,
        sourceId: source.sourceId,
        side: source.side,
        amount: source.amount
      });
      continue;
    }
    if (existing.amount !== source.amount) {
      await tx.execute(
        sql`update dandorak_payment_order_map set amount = ${source.amount} where id = ${existing.id}`
      );
    }
  }
  const removedRefs = previousRefs.filter(
    (prev) => !new Set(desiredRows.map(sourceKey)).has(sourceKey(prev))
  );
  await updateSourceStatusesBatch(
    tx,
    desiredRows,
    mode === 'temporary' ? 'partially_complete' : 'complete_manual'
  );
  await updateSourceStatusesBatch(tx, removedRefs, 'initial');
}
async function applyManualMappingTemporary(input) {
  validateManualWriteInput(input);
  return db.transaction(async (tx) => {
    const executor = tx;
    const refs = input.rows.map(toSourceRefFromWorkingRow);
    const sources = await fetchSourceSnapshots(refs, executor);
    const isExistingGroupMasterOnlyDissolve =
      input.groupId != null && input.rows.length === 1 && input.rows[0]?.role === 'master';
    const left = sources.filter((s) => s.side === 'left');
    const right = sources.filter((s) => s.side === 'right');
    if (!isExistingGroupMasterOnlyDissolve && (!left.length || !right.length)) {
      throw new PaymentManagementCoreError(
        'SOURCE_INVALID',
        '좌/우 source는 각각 최소 1건 이상이어야 합니다.'
      );
    }
    const existingGroupIds = [...new Set(sources.map((s) => s.groupId).filter((id) => id != null))];
    if (existingGroupIds.length > 1)
      throw new PaymentManagementCoreError('SOURCE_INVALID', '이미 다른 그룹에 속한 항목입니다.');
    if (input.groupId == null && existingGroupIds.length > 0)
      throw new PaymentManagementCoreError(
        'SOURCE_INVALID',
        '신규 group에는 group 미소속 source만 사용할 수 있습니다.'
      );
    if (input.groupId != null && existingGroupIds.some((id) => id !== input.groupId))
      throw new PaymentManagementCoreError(
        'SOURCE_INVALID',
        '다른 group에 속한 source는 추가할 수 없습니다.'
      );
    const groupId = input.groupId ?? (await getNextPaymentGroupId(executor));
    const previousRefs = input.groupId ? await fetchGroupMappedSourceRefs(executor, input.groupId) : [];
    await persistManualRows({
      tx: executor,
      groupId,
      desiredRows: sources,
      mode: 'temporary',
      previousRefs,
      masterSourceKey: input.masterSourceKey
    });
    const reloadedRows = await fetchGroupMappedSourceRefs(executor, groupId);
    if (reloadedRows.length === 0) {
      return { groupId, rows: [], createdRemain: null, dissolved: true };
    }
    const masterRef = reloadedRows[0];
    return {
      groupId,
      rows: (
        await loadManualMappingWorkingGroup({
          sourceType: masterRef.sourceType,
          sourceTable: masterRef.sourceType === 'remain' ? 'quote' : masterRef.sourceType,
          sourceId: masterRef.sourceId,
          executor
        })
      ).rows,
      createdRemain: null
    };
  });
}
async function completeManualMapping(input) {
  validateManualWriteInput(input);
  return db.transaction(async (tx) => {
    const executor = tx;
    const refs = input.rows.map(toSourceRefFromWorkingRow);
    const sources = await fetchSourceSnapshots(refs, executor);
    const isSingleRowCompleteAllowed =
      input.allowSingleRowComplete === true && input.rows.length === 1 && input.rows[0]?.role === 'master';
    const left = sources.filter((s) => s.side === 'left');
    const right = sources.filter((s) => s.side === 'right');
    if (!isSingleRowCompleteAllowed && (!left.length || !right.length)) {
      throw new PaymentManagementCoreError(
        'SOURCE_INVALID',
        '좌/우 source는 각각 최소 1건 이상이어야 합니다.'
      );
    }
    const groupId = input.groupId ?? (await getNextPaymentGroupId(executor));
    const previousRefs = input.groupId ? await fetchGroupMappedSourceRefs(executor, input.groupId) : [];
    await persistManualRows({
      tx: executor,
      groupId,
      desiredRows: sources,
      mode: 'complete',
      previousRefs,
      masterSourceKey: input.masterSourceKey
    });
    const leftTotal = left.reduce((s, r) => s + r.amount, 0);
    const rightTotal = right.reduce((s, r) => s + r.amount, 0);
    const diff = leftTotal - rightTotal;
    let createdRemain = null;
    if (diff !== 0) {
      const remainSource =
        diff > 0
          ? await resolveLatestSourceForRemain(sources, 'left', ['quote'], executor)
          : await resolveLatestSourceForRemain(sources, 'right', ['card', 'tax'], executor);
      const remainId = await createRemain(executor, {
        sourceType: remainSource.sourceType,
        sourceId: remainSource.sourceId,
        amount: Math.abs(diff),
        reason: diff > 0 ? 'shortage' : 'overage'
      });
      createdRemain = {
        id: remainId,
        source_table: diff > 0 ? 'quote' : remainSource.sourceType,
        source_id: remainSource.sourceId,
        amount: Math.abs(diff)
      };
    }
    const remainIds = sources.filter((s) => s.sourceType === 'remain').map((s) => s.sourceId);
    if (remainIds.length) {
      await executor.execute(
        sql`update settle_remained set status = 'complete' where id in (${toSqlNumberList(remainIds)})`
      );
    }
    return {
      groupId,
      rows: (
        await loadManualMappingWorkingGroup({
          sourceType: sources[0].sourceType,
          sourceTable:
            sources[0].sourceType === 'remain'
              ? (sources[0].remainSourceType ?? 'quote')
              : sources[0].sourceType,
          sourceId: sources[0].sourceId,
          executor
        })
      ).rows,
      createdRemain
    };
  });
}
const normalizeDateFilter = (value) => {
  const text = String(value ?? '').trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : null;
};
const autoDateParts = (value) => {
  const [year, month, day] = value.split('-').map(Number);
  return { year, month, day };
};
const formatAutoUtcDateTime = (value) => value.toISOString().slice(0, 19).replace('T', ' ');
const kstAutoDateRangeToUtc = (from, to) => {
  const fromParts = autoDateParts(from);
  const toParts = autoDateParts(to);
  return {
    fromUtc: formatAutoUtcDateTime(
      new Date(Date.UTC(fromParts.year, fromParts.month - 1, fromParts.day) - 9 * 60 * 60 * 1e3)
    ),
    toUtcExclusive: formatAutoUtcDateTime(
      new Date(Date.UTC(toParts.year, toParts.month - 1, toParts.day + 1) - 9 * 60 * 60 * 1e3)
    )
  };
};
const defaultAutoMappingRange = () => {
  const today = new Date();
  const fromDate = new Date(today);
  fromDate.setDate(today.getDate() - 7);
  const toInput = (date) =>
    `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  return { from: toInput(fromDate), to: toInput(today) };
};
const mapAutoSourceRows = (rows) =>
  rows
    .map((row) => ({
      sourceType: String(row.source_type),
      sourceId: toNumber(row.source_id),
      amount: toNumber(row.amount),
      date: String(row.row_date ?? ''),
      time: row.row_time ? String(row.row_time) : null
    }))
    .filter((row) => row.sourceId > 0 && row.date.length > 0);
const fetchAutoMappingStep1Sources = async ({ from, to, executor = db }) => {
  const defaults = defaultAutoMappingRange();
  const fromDate = normalizeDateFilter(from) ?? defaults.from;
  const toDate = normalizeDateFilter(to) ?? defaults.to;
  const quoteDateRange = kstAutoDateRangeToUtc(fromDate, toDate);
  const taxColumns = await getTableColumns(executor, 'tax_invoice_sales');
  const taxStatusSql = getTaxStatusSql(taxColumns);
  const taxDateSql = taxColumns.has('item_date')
    ? sql.raw('coalesce(t.item_date, t.write_date, t.issue_date, t.transmit_date, date(t.created_at))')
    : sql.raw('coalesce(t.write_date, t.issue_date, t.transmit_date, date(t.created_at))');
  const quoteResult = await executor.execute(sql`
    select
      'quote' as source_type,
      q.id as source_id,
      coalesce(q.final_amount, 0) as amount,
      date_format(convert_tz(oh.order_date, '+00:00', '+09:00'), '%Y-%m-%d') as row_date,
      date_format(convert_tz(oh.order_date, '+00:00', '+09:00'), '%H:%i:%s') as row_time
    from dandorak_quote_header q
    inner join dandorak_order_header oh on oh.id = q.order_header_id
    left join dandorak_payment_order_map m on m.quote_id = q.id
    where q.status = 'initial'
      and coalesce(oh.cancel_yn, 0) = 0
      and m.id is null
      and oh.order_date >= ${quoteDateRange.fromUtc}
      and oh.order_date < ${quoteDateRange.toUtcExclusive}
    order by row_date asc, row_time asc, q.id asc
  `);
  const cardResult = await executor.execute(sql`
    select
      'card' as source_type,
      c.id as source_id,
      coalesce(c.approval_amount, 0) as amount,
      date_format(c.transaction_date, '%Y-%m-%d') as row_date,
      date_format(c.transaction_time, '%H:%i:%s') as row_time
    from card_approval_details c
    left join dandorak_payment_order_map m on m.card_id = c.id
    where c.status = 'initial'
      and coalesce(c.cancel_yn, 0) = 0
      and m.id is null
      and c.transaction_date between ${fromDate} and ${toDate}
      and coalesce(c.approval_amount, 0) > 0
    order by row_date asc, row_time asc, c.id asc
  `);
  const taxResult = await executor.execute(sql`
    select
      'tax' as source_type,
      t.id as source_id,
      t.total_amount as amount,
      date_format(${taxDateSql}, '%Y-%m-%d') as row_date,
      null as row_time
    from tax_invoice_sales t
    left join dandorak_payment_order_map m on m.tax_id = t.id
    where ${taxStatusSql} = 'initial'
      and coalesce(t.cancel_yn, 0) = 0
      and m.id is null
      and ${taxDateSql} between ${fromDate} and ${toDate}
      and t.total_amount > 0
    order by row_date asc, t.id asc
  `);
  return {
    quoteRows: mapAutoSourceRows(toRows(quoteResult)),
    paymentRows: mapAutoSourceRows([...toRows(cardResult), ...toRows(taxResult)]),
    from: fromDate,
    to: toDate
  };
};
const autoAmountGroup = (amount, tolerance) =>
  Math.round(amount / Math.max(1, tolerance)) * Math.max(1, tolerance);
const autoSourceSortKey = (row) => `${row.date} ${row.time ?? '99:99:99'} ${row.sourceType}:${row.sourceId}`;
const autoCandidateId = (quotes, payments) =>
  [
    quotes.map((row) => row.sourceId).join('-'),
    payments.map((row) => `${row.sourceType}${row.sourceId}`).join('-')
  ].join('__');
async function previewAutoMappingStep1({ from, to, tolerance = DEFAULT_TOLERANCE, executor = db } = {}) {
  const { quoteRows, paymentRows } = await fetchAutoMappingStep1Sources({ from, to, executor });
  const quoteGroups = new Map();
  const paymentGroups = new Map();
  quoteRows.forEach((row) => {
    const key = `${row.date}:${autoAmountGroup(row.amount, tolerance)}`;
    quoteGroups.set(key, [...(quoteGroups.get(key) ?? []), row]);
  });
  paymentRows.forEach((row) => {
    const key = `${row.date}:${autoAmountGroup(row.amount, tolerance)}`;
    paymentGroups.set(key, [...(paymentGroups.get(key) ?? []), row]);
  });
  const nextGroupId = await getNextPaymentGroupId(executor);
  const candidates = [];
  const zeroQuotes = quoteRows.filter((row) => row.amount === 0);
  zeroQuotes.forEach((row, idx) => {
    candidates.push({
      candidateId: `zero-quote-${row.sourceId}`,
      previewKey: buildAutoPreviewKey({
        plannedGroupId: nextGroupId + idx,
        sourceId: row.sourceId,
        zero: true
      }),
      plannedGroupId: nextGroupId + idx,
      date: row.date,
      amountGroup: 0,
      quoteRows: [row],
      paymentRows: [],
      totals: { quote: 0, payment: 0, diff: 0 },
      expectedStatus: 'complete_auto',
      preview: {
        plannedGroupId: null,
        status: 'complete_auto',
        canApply: true,
        totals: { left: 0, right: 0, diff: 0, absDiff: 0, balancedAmount: 0 },
        mapRows: [],
        sources: [],
        createdRemain: null,
        validationErrors: [],
        previewKey: `zero-${row.sourceId}`,
        method: 'auto'
      }
    });
  });
  for (const [key, quotes] of [...quoteGroups.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const payments = paymentGroups.get(key) ?? [];
    if (!quotes.length || quotes.length !== payments.length) continue;
    const sortedQuotes = [...quotes].sort((a, b) => autoSourceSortKey(a).localeCompare(autoSourceSortKey(b)));
    const sortedPayments = [...payments].sort((a, b) =>
      autoSourceSortKey(a).localeCompare(autoSourceSortKey(b))
    );
    const quoteTotal = sortedQuotes.reduce((sum, row) => sum + row.amount, 0);
    const paymentTotal = sortedPayments.reduce((sum, row) => sum + row.amount, 0);
    if (quoteTotal !== paymentTotal) continue;
    const preview = await previewPaymentMapping(
      {
        left: sortedQuotes.map((row) => ({ sourceType: 'quote', sourceId: row.sourceId })),
        right: sortedPayments.map((row) => ({ sourceType: row.sourceType, sourceId: row.sourceId })),
        method: 'auto',
        tolerance: 0
      },
      executor
    );
    if (!preview.canApply || preview.status !== 'complete_auto') continue;
    const [date, amountGroupText] = key.split(':');
    candidates.push({
      candidateId: autoCandidateId(sortedQuotes, sortedPayments),
      previewKey: autoPreviewKeyForMapping(preview, nextGroupId + candidates.length),
      plannedGroupId: nextGroupId + candidates.length,
      date,
      amountGroup: Number(amountGroupText),
      quoteRows: sortedQuotes,
      paymentRows: sortedPayments,
      totals: {
        quote: quoteTotal,
        payment: paymentTotal,
        diff: quoteTotal - paymentTotal
      },
      expectedStatus: 'complete_auto',
      preview
    });
  }
  return {
    candidates,
    summary: {
      candidateCount: candidates.length,
      quoteCount: candidates.reduce((sum, candidate) => sum + candidate.quoteRows.length, 0),
      paymentCount: candidates.reduce((sum, candidate) => sum + candidate.paymentRows.length, 0),
      totalQuoteAmount: candidates.reduce((sum, candidate) => sum + candidate.totals.quote, 0),
      totalPaymentAmount: candidates.reduce((sum, candidate) => sum + candidate.totals.payment, 0)
    }
  };
}
async function applyAutoMappingStep1({ candidateIds, previewKeys, from, to, tolerance = DEFAULT_TOLERANCE }) {
  return db.transaction(async (tx) => {
    const preview = await previewAutoMappingStep1({ from, to, tolerance, executor: tx });
    const selected = new Set(candidateIds);
    const candidates = preview.candidates.filter((candidate) => selected.has(candidate.candidateId));
    if (!candidates.length || candidates.length !== selected.size) {
      throw new PaymentManagementCoreError('PREVIEW_NOT_APPLICABLE', '적용할 자동맵핑 후보가 없습니다.', 409);
    }
    const appliedGroupIds = [];
    let insertedMapCount = 0;
    for (const candidate of candidates) {
      assertAutoPreviewKey(previewKeys[candidate.candidateId], candidate.previewKey);
      if (
        candidate.quoteRows.length > 0 &&
        candidate.paymentRows.length === 0 &&
        candidate.totals.quote === 0
      ) {
        for (const quote of candidate.quoteRows) {
          await insertMapRow(tx, candidate.plannedGroupId, {
            sourceType: 'quote',
            sourceId: quote.sourceId,
            side: 'left',
            amount: 0
          });
        }
        await updateSourceStatusesBatch(
          tx,
          candidate.quoteRows.map((row) => ({ sourceType: 'quote', sourceId: row.sourceId })),
          'complete_auto'
        );
        insertedMapCount += candidate.quoteRows.length;
        appliedGroupIds.push(candidate.plannedGroupId);
        continue;
      }
      const result = await applyCompleteAutoMappingPreview(tx, candidate.preview, candidate.plannedGroupId);
      insertedMapCount += result.insertedMapCount;
      appliedGroupIds.push(result.appliedGroupId);
    }
    return {
      appliedCount: candidates.length,
      insertedMapCount,
      appliedGroupIds
    };
  });
}
const AUTO_MAPPING_STEP2_AMOUNT_MISMATCH_MESSAGE =
  '총 금액이 맞지 않습니다. 잔여목록 맵핑 기능을 활용해주세요.';
const mapAutoStep2SourceRows = (rows) =>
  rows
    .map((row) => ({
      sourceType: String(row.source_type),
      sourceId: toNumber(row.source_id),
      amount: toNumber(row.amount),
      date: String(row.row_date ?? ''),
      time: row.row_time ? String(row.row_time) : null,
      groupId: toNullableNumber(row.group_id),
      mapId: toNullableNumber(row.map_id),
      company: row.company ? String(row.company) : null,
      phone: row.phone ? String(row.phone) : null,
      approvalNo: row.approval_no ? String(row.approval_no) : null,
      orderHeaderId: toNullableNumber(row.order_header_id)
    }))
    .filter((row) => row.sourceId > 0 && row.date.length > 0);
const fetchAutoMappingStep2Sources = async ({ from, to, executor = db }) => {
  const defaults = defaultAutoMappingRange();
  const fromDate = normalizeDateFilter(from) ?? defaults.from;
  const toDate = normalizeDateFilter(to) ?? defaults.to;
  const quoteDateRange = kstAutoDateRangeToUtc(fromDate, toDate);
  const taxColumns = await getTableColumns(executor, 'tax_invoice_sales');
  const taxStatusSql = getTaxStatusSql(taxColumns);
  const taxDateSql = taxColumns.has('item_date')
    ? sql.raw('coalesce(t.item_date, t.write_date, t.issue_date, t.transmit_date, date(t.created_at))')
    : sql.raw('coalesce(t.write_date, t.issue_date, t.transmit_date, date(t.created_at))');
  const quoteResult = await executor.execute(sql`
    select
      'quote' as source_type,
      q.id as source_id,
      coalesce(q.final_amount, 0) as amount,
      date_format(convert_tz(oh.order_date, '+00:00', '+09:00'), '%Y-%m-%d') as row_date,
      date_format(convert_tz(oh.order_date, '+00:00', '+09:00'), '%H:%i:%s') as row_time,
      m.group_id,
      m.id as map_id,
      coalesce(q.client_name, q.title, oh.title, '') as company,
      coalesce(q.phone, oh.phone) as phone,
      null as approval_no,
      oh.id as order_header_id
    from dandorak_quote_header q
    inner join dandorak_order_header oh on oh.id = q.order_header_id
    left join dandorak_payment_order_map m on m.quote_id = q.id
    where q.status = 'initial'
      and coalesce(oh.cancel_yn, 0) = 0
      and oh.order_date >= ${quoteDateRange.fromUtc}
      and oh.order_date < ${quoteDateRange.toUtcExclusive}
      and m.id is null
    order by row_date asc, row_time asc, q.id asc
  `);
  const cardResult = await executor.execute(sql`
    select
      'card' as source_type,
      c.id as source_id,
      coalesce(c.approval_amount, 0) as amount,
      date_format(c.transaction_date, '%Y-%m-%d') as row_date,
      date_format(c.transaction_time, '%H:%i:%s') as row_time,
      m.group_id,
      m.id as map_id,
      c.card_company as company,
      c.card_number as phone,
      c.approval_no,
      null as order_header_id
    from card_approval_details c
    left join dandorak_payment_order_map m on m.card_id = c.id
    where c.status = 'initial'
      and coalesce(c.cancel_yn, 0) = 0
      and c.transaction_date between ${fromDate} and ${toDate}
      and coalesce(c.approval_amount, 0) > 0
      and m.id is null
    order by row_date asc, row_time asc, c.id asc
  `);
  const taxResult = await executor.execute(sql`
    select
      'tax' as source_type,
      t.id as source_id,
      t.total_amount as amount,
      date_format(${taxDateSql}, '%Y-%m-%d') as row_date,
      null as row_time,
      m.group_id,
      m.id as map_id,
      coalesce(t.customer_company_name, t.supplier_company_name) as company,
      coalesce(t.customer_biz_no, t.supplier_biz_no) as phone,
      null as approval_no,
      null as order_header_id
    from tax_invoice_sales t
    left join dandorak_payment_order_map m on m.tax_id = t.id
    where ${taxStatusSql} = 'initial'
      and coalesce(t.cancel_yn, 0) = 0
      and ${taxDateSql} between ${fromDate} and ${toDate}
      and t.total_amount > 0
      and m.id is null
    order by row_date asc, t.id asc
  `);
  return {
    quoteRows: mapAutoStep2SourceRows(toRows(quoteResult)),
    paymentRows: mapAutoStep2SourceRows([...toRows(cardResult), ...toRows(taxResult)]),
    from: fromDate,
    to: toDate
  };
};
const autoStep2RecommendationId = (focus, candidates) =>
  [
    `${focus.sourceType}${focus.sourceId}`,
    candidates
      .map((candidate) => `${candidate.sourceType}${candidate.sourceId}`)
      .sort()
      .join('-')
  ].join('__');
const toYmd = (value) => (value ?? '').slice(0, 10);
const normalizeStep2SelectionRefs = (refs, sourceType) =>
  refs.map(normalizeSourceRef).filter((ref) => !sourceType || ref.sourceType === sourceType);
async function previewAutoMappingStep2Selection({ left, right, executor = db }) {
  if (!left.length && !right.length) return null;
  if (!left.length || !right.length) {
    const plannedGroupId2 = await getNextPaymentGroupId(executor);
    const zeroClose = left.length > 0 || right.length > 0;
    return {
      previewKey: buildAutoPreviewKey({ plannedGroupId: plannedGroupId2, left, right, error: 'single-side' }),
      plannedGroupId: plannedGroupId2,
      groupMode: 'new',
      expectedStatus: 'complete_auto',
      canApply: zeroClose,
      usedAmount: 0,
      totals: { quote: 0, payment: 0, diff: 0 },
      validationErrors: zeroClose ? [] : ['견적/결제 후보가 없습니다.']
    };
  }
  const sources = await fetchSourceSnapshots([...left, ...right], executor);
  const existingGroupIds = [
    ...new Set(sources.map((source) => source.groupId).filter((groupId) => groupId != null))
  ].sort((a, b) => a - b);
  const plannedGroupId = existingGroupIds[0] ?? (await getNextPaymentGroupId(executor));
  const validationErrors = [];
  if (existingGroupIds.length > 1) {
    validationErrors.push('서로 다른 기존 group의 source는 동시에 후보맵핑할 수 없습니다.');
  }
  validationErrors.push(...validateSourceSnapshots(sources, plannedGroupId));
  sources.forEach((source) => {
    if (source.status !== 'initial') {
      validationErrors.push(`${source.sourceType}:${source.sourceId} is not initial.`);
    }
    if (source.sourceType === 'remain') {
      validationErrors.push('remain source는 자동맵핑 후보추천에서 제외됩니다.');
    }
  });
  const quoteTotal = sources
    .filter((source) => source.side === 'left')
    .reduce((sum, source) => sum + source.amount, 0);
  const paymentTotal = sources
    .filter((source) => source.side === 'right')
    .reduce((sum, source) => sum + source.amount, 0);
  const diff = quoteTotal - paymentTotal;
  if (diff !== 0) {
    validationErrors.push(AUTO_MAPPING_STEP2_AMOUNT_MISMATCH_MESSAGE);
  }
  const previewPayload = {
    plannedGroupId,
    groupMode: existingGroupIds.length ? 'existing' : 'new',
    expectedStatus: 'complete_auto',
    canApply: validationErrors.length === 0,
    usedAmount: Math.min(quoteTotal, paymentTotal),
    totals: {
      quote: quoteTotal,
      payment: paymentTotal,
      diff
    },
    validationErrors
  };
  return {
    previewKey: buildAutoPreviewKey({
      ...previewPayload,
      sources: sources
        .map(sourceSnapshotFingerprint)
        .sort((a, b) => sourceRefSortKey(a).localeCompare(sourceRefSortKey(b)))
    }),
    ...previewPayload
  };
}
async function previewAutoMappingStep2({
  from,
  to,
  selectedQuotes = [],
  selectedPayments = [],
  executor = db
} = {}) {
  const { quoteRows, paymentRows } = await fetchAutoMappingStep2Sources({ from, to, executor });
  const orderTotals = new Map();
  quoteRows.forEach((row) => {
    if (row.orderHeaderId == null) return;
    orderTotals.set(row.orderHeaderId, (orderTotals.get(row.orderHeaderId) ?? 0) + row.amount);
  });
  const prioritizedQuoteRows = quoteRows
    .map((quote) => {
      const quoteDateYmd = toYmd(quote.date);
      const orderTotalAmount =
        quote.orderHeaderId != null ? (orderTotals.get(quote.orderHeaderId) ?? quote.amount) : quote.amount;
      let hasSameAmountCandidate = false;
      let hasSameOrderTotalCandidate = false;
      let hasSameDateCandidate = false;
      for (const payment of paymentRows) {
        if (payment.amount === quote.amount) hasSameAmountCandidate = true;
        if (payment.amount === orderTotalAmount) hasSameOrderTotalCandidate = true;
        if (toYmd(payment.date) === quoteDateYmd) hasSameDateCandidate = true;
        if (hasSameAmountCandidate && hasSameOrderTotalCandidate && hasSameDateCandidate) break;
      }
      if (hasSameAmountCandidate)
        return {
          ...quote,
          candidatePriority: 1,
          candidateBadgeLabel: '금액 동일',
          candidateBadgeColor: 'blue'
        };
      if (hasSameOrderTotalCandidate)
        return {
          ...quote,
          candidatePriority: 2,
          candidateBadgeLabel: '총액 동일',
          candidateBadgeColor: 'green'
        };
      if (hasSameDateCandidate)
        return {
          ...quote,
          candidatePriority: 3,
          candidateBadgeLabel: '날짜 동일',
          candidateBadgeColor: 'orange'
        };
      return null;
    })
    .filter((row) => row !== null)
    .map((row) => row)
    .sort(
      (a, b) =>
        (a.candidatePriority ?? 9) - (b.candidatePriority ?? 9) ||
        a.date.localeCompare(b.date) ||
        (a.time ?? '').localeCompare(b.time ?? '') ||
        a.sourceId - b.sourceId
    );
  const focusedQuoteId = normalizeStep2SelectionRefs(selectedQuotes, 'quote')[0]?.sourceId ?? null;
  const focusedQuote = focusedQuoteId
    ? (prioritizedQuoteRows.find((row) => row.sourceId === focusedQuoteId) ?? null)
    : null;
  const focusedOrderTotal = focusedQuote
    ? prioritizedQuoteRows
        .filter((row) => row.orderHeaderId === focusedQuote.orderHeaderId)
        .reduce((sum, row) => sum + row.amount, 0)
    : null;
  const candidatePaymentRows = focusedQuote
    ? paymentRows.filter((payment) => {
        const quoteDateYmd = toYmd(focusedQuote.date);
        const paymentDateYmd = toYmd(payment.date);
        const sameDate = paymentDateYmd === quoteDateYmd;
        const sameAmount = payment.amount === focusedQuote.amount;
        const sameOrderTotal = focusedOrderTotal !== null && payment.amount === focusedOrderTotal;
        const matchReasons = [];
        if (sameDate) matchReasons.push('날짜 동일');
        if (sameAmount) matchReasons.push('견적 금액 동일');
        if (sameOrderTotal) matchReasons.push('주문 총액 동일');
        const included = matchReasons.length > 0;
        return included;
      })
    : [];
  const recommendations = [];
  if (focusedQuote) {
    const focus = { sourceType: 'quote', sourceId: focusedQuote.sourceId };
    const candidates = candidatePaymentRows.map((payment) => ({
      sourceType: payment.sourceType,
      sourceId: payment.sourceId
    }));
    if (candidates.length) {
      recommendations.push({
        recommendationId: autoStep2RecommendationId(focus, candidates),
        focus,
        candidates,
        reasons: []
      });
    }
  }
  const left = normalizeStep2SelectionRefs(selectedQuotes, 'quote');
  const right = normalizeStep2SelectionRefs(selectedPayments).filter(
    (ref) => ref.sourceType === 'card' || ref.sourceType === 'tax'
  );
  const selectionPreview = await previewAutoMappingStep2Selection({ left, right, executor });
  return {
    quoteRows: prioritizedQuoteRows,
    paymentRows: candidatePaymentRows,
    recommendations,
    selectionPreview,
    summary: {
      quoteCount: prioritizedQuoteRows.length,
      paymentCount: paymentRows.length,
      recommendationCount: recommendations.length,
      totalQuoteAmount: prioritizedQuoteRows.reduce((sum, row) => sum + row.amount, 0),
      totalPaymentAmount: paymentRows.reduce((sum, row) => sum + row.amount, 0)
    }
  };
}
async function applyAutoMappingStep2({ selectedQuotes, selectedPayments, previewKey }) {
  return db.transaction(async (tx) => {
    const left = normalizeStep2SelectionRefs(selectedQuotes, 'quote');
    const right = normalizeStep2SelectionRefs(selectedPayments).filter(
      (ref) => ref.sourceType === 'card' || ref.sourceType === 'tax'
    );
    const selectionPreview = await previewAutoMappingStep2Selection({ left, right, executor: tx });
    if (!selectionPreview) {
      throw new PaymentManagementCoreError('PREVIEW_NOT_APPLICABLE', '적용할 후보를 선택해주세요.');
    }
    assertAutoPreviewKey(previewKey, selectionPreview.previewKey);
    if (selectionPreview.totals.diff !== 0) {
      throw new PaymentManagementCoreError('AMOUNT_MISMATCH', AUTO_MAPPING_STEP2_AMOUNT_MISMATCH_MESSAGE);
    }
    if (!selectionPreview.canApply) {
      throw new PaymentManagementCoreError(
        'PREVIEW_NOT_APPLICABLE',
        selectionPreview.validationErrors[0] ?? '후보가 더 이상 적용 가능한 상태가 아닙니다.',
        409
      );
    }
    const mappingPreview = await previewPaymentMapping(
      {
        left,
        right,
        method: 'auto',
        groupId: selectionPreview.plannedGroupId,
        tolerance: 0
      },
      tx
    );
    assertCompleteAutoMappingPreview(mappingPreview);
    const result = await applyCompleteAutoMappingPreview(tx, mappingPreview, selectionPreview.plannedGroupId);
    return {
      appliedGroupId: result.appliedGroupId,
      insertedMapCount: result.insertedMapCount,
      expectedStatus: 'complete_auto',
      totals: selectionPreview.totals
    };
  });
}
export {
  PaymentManagementCoreError,
  applyAutoMappingStep1,
  applyAutoMappingStep2,
  applyManualMappingTemporary,
  applyManualPaymentMapping,
  applyRemainPaymentMapping,
  completeManualMapping,
  fetchGroupMapRowsDetailed,
  fetchManualMappingSources,
  fetchRemainMappingSources,
  fetchSourceSnapshots,
  forceCompleteRemain,
  isAmountBalanced,
  loadManualMappingWorkingGroup,
  previewAutoMappingStep1,
  previewAutoMappingStep2,
  previewManualPaymentMapping,
  previewRemainPaymentMapping
};
