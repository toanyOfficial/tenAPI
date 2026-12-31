// Adapted from dandorak_web e8514ac, lib/payment-management-query-service.ts
import { sql } from 'drizzle-orm';
import { db } from '../orders/db.js';
const PAYMENT_STATUSES = ['initial', 'partially_complete', 'complete_manual', 'complete_auto'];
const PaymentManagementValidationError = class extends Error {
  constructor(code, message, field, status = 400) {
    super(message);
    this.code = code;
    this.field = field;
    this.status = status;
    this.name = 'PaymentManagementValidationError';
  }
  code;
  field;
  status;
};
const statusLabels = {
  initial: '초기',
  partially_complete: '부분완료',
  complete_manual: '수기완료',
  complete_auto: '자동완료'
};
const statusRank = {
  initial: 0,
  partially_complete: 1,
  complete_manual: 2,
  complete_auto: 3
};
const toRows = (result) => {
  if (Array.isArray(result)) {
    const first = result[0];
    if (Array.isArray(first)) return first;
    return result;
  }
  const withRows = result;
  return Array.isArray(withRows.rows) ? withRows.rows : [];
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
const toNullableString = (value) => {
  if (value === null || value === void 0) return null;
  const text = String(value);
  return text.length ? text : null;
};
const isPaymentStatus = (value) => PAYMENT_STATUSES.includes(value);
const normalizeDate = (value, fallback, field) => {
  const normalized = value?.trim() || fallback;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(normalized)) {
    throw new PaymentManagementValidationError('DATE_INVALID', '날짜는 YYYY-MM-DD 형식이어야 합니다.', field);
  }
  return normalized;
};
const toDateInput = (dateValue) => {
  const monthToken = String(dateValue.getMonth() + 1).padStart(2, '0');
  const dayToken = String(dateValue.getDate()).padStart(2, '0');
  return `${dateValue.getFullYear()}-${monthToken}-${dayToken}`;
};
const getDefaultDateRange = () => {
  const today = new Date();
  const fromDate = new Date(today);
  fromDate.setDate(today.getDate() - 7);
  return {
    from: toDateInput(fromDate),
    to: toDateInput(today)
  };
};
const normalizeAmount = (value) => {
  const text = String(value ?? '')
    .replace(/,/g, '')
    .trim();
  if (!text) return null;
  const numeric = Number(text);
  if (!Number.isFinite(numeric) || numeric < 0) {
    throw new PaymentManagementValidationError(
      'AMOUNT_INVALID',
      '금액 검색값이 올바르지 않습니다.',
      'amount'
    );
  }
  return numeric;
};
const normalizeLimit = (value) => {
  const limit = Number(value ?? 100);
  if (!Number.isFinite(limit)) {
    throw new PaymentManagementValidationError('LIMIT_INVALID', 'limit이 올바르지 않습니다.', 'limit');
  }
  return Math.min(Math.max(Math.trunc(limit), 1), 300);
};
const normalizeOffset = (value) => {
  const offset = Number(value ?? 0);
  if (!Number.isFinite(offset) || offset < 0) {
    throw new PaymentManagementValidationError('OFFSET_INVALID', 'offset이 올바르지 않습니다.', 'offset');
  }
  return Math.trunc(offset);
};
const normalizePaymentManagementFilters = (filters) => {
  const defaultRange = getDefaultDateRange();
  const from = normalizeDate(filters.from, defaultRange.from, 'from');
  const to = normalizeDate(filters.to, defaultRange.to, 'to');
  if (from > to) {
    throw new PaymentManagementValidationError('DATE_RANGE_INVALID', 'from은 to보다 클 수 없습니다.', 'from');
  }
  const status = filters.status?.trim() || 'all';
  if (status !== 'all' && !isPaymentStatus(status)) {
    throw new PaymentManagementValidationError('STATUS_INVALID', '유효하지 않은 status입니다.', 'status');
  }
  return {
    from,
    to,
    company: filters.company?.trim() || null,
    phone: filters.phone?.replace(/\D/g, '') || null,
    amount: normalizeAmount(filters.amount),
    approvalNo: filters.approvalNo?.trim() || null,
    status,
    limit: normalizeLimit(filters.limit),
    offset: normalizeOffset(filters.offset)
  };
};
const tableColumnCache = new Map();
const getTableColumns = async (tableName) => {
  const cached = tableColumnCache.get(tableName);
  if (cached) return cached;
  const result = await db.execute(sql`
    select column_name
    from information_schema.columns
    where table_schema = database()
      and table_name = ${tableName}
  `);
  const columns = new Set(toRows(result).map((row) => String(row.column_name)));
  tableColumnCache.set(tableName, columns);
  return columns;
};
const parseDateParts = (value) => {
  const [year, month, day] = value.split('-').map(Number);
  return { year, month, day };
};
const formatUtcDateTime = (value) => value.toISOString().slice(0, 19).replace('T', ' ');
const addDays = (value, days) => {
  const { year, month, day } = parseDateParts(value);
  return toDateInput(new Date(Date.UTC(year, month - 1, day + days)));
};
const kstDateRangeToUtc = (from, to) => {
  const fromParts = parseDateParts(from);
  const toParts = parseDateParts(to);
  return {
    fromUtc: formatUtcDateTime(
      new Date(Date.UTC(fromParts.year, fromParts.month - 1, fromParts.day) - 9 * 60 * 60 * 1e3)
    ),
    toUtcExclusive: formatUtcDateTime(
      new Date(Date.UTC(toParts.year, toParts.month - 1, toParts.day + 1) - 9 * 60 * 60 * 1e3)
    )
  };
};
const getTaxDateExpression = (columns) => {
  if (columns.has('item_date')) return sql.raw('coalesce(t.item_date, t.write_date)');
  return sql.raw('t.write_date');
};
const getTaxAmountExpression = (columns) => {
  if (columns.has('total_amount')) return sql.raw('t.total_amount');
  return sql.raw('null');
};
const getTaxStatusExpression = (columns) => {
  if (columns.has('status')) return sql.raw('t.status');
  return sql.raw("'initial'");
};
const getTaxCancelCondition = (columns) => {
  if (columns.has('cancel_yn')) return sql`coalesce(t.cancel_yn, 0) = 0`;
  return sql`1 = 1`;
};
const mapRawRow = (row) => {
  const sourceType = String(row.source_type ?? 'quote');
  const remainSourceType = toNullableString(row.remain_source_type);
  const side = String(row.side ?? 'left') === 'right' ? 'right' : 'left';
  const status = isPaymentStatus(row.status) ? row.status : 'initial';
  const isMapped = Boolean(toNumber(row.is_mapped));
  const isRemain = Boolean(toNumber(row.is_remain));
  const normalizedAmount = toNumber(row.amount);
  const orderTotalAmount = toNullableNumber(row.order_total_amount);
  return {
    sourceType,
    sourceId: toNumber(row.source_id),
    side,
    groupId: toNullableNumber(row.group_id),
    mapId: toNullableNumber(row.map_id),
    isMapped,
    isRemain,
    remainSourceType,
    remainStatus: toNullableString(row.remain_status),
    status,
    date: toNullableString(row.row_date),
    time: toNullableString(row.row_time),
    writtenDate: toNullableString(row.written_date),
    company: toNullableString(row.company),
    phone: toNullableString(row.phone),
    approvalNo: toNullableString(row.approval_no),
    amount: normalizedAmount,
    orderHeaderId: toNullableNumber(row.order_header_id),
    orderTotalAmount,
    highlight: {
      cancelExcluded: false,
      amountMismatch:
        orderTotalAmount !== null && normalizedAmount > 0 && orderTotalAmount !== normalizedAmount,
      remain: isRemain,
      unmapped: !isMapped
    },
    isFirstInGroup: false
  };
};
const createGroupKey = (row) => {
  if (row.groupId) return `group:${row.groupId}`;
  if (row.sourceType === 'quote') return `quote:${row.sourceId}`;
  return `standalone:${row.sourceType}:${row.sourceId}`;
};
const PAYMENT_TOTAL_TOLERANCE = 10;
const resolveGroupStatus = (rows, totalLeftAmount, totalRightAmount) => {
  if (!rows.some((row) => row.isMapped)) return 'initial';
  const balanced = Math.abs(totalLeftAmount - totalRightAmount) <= PAYMENT_TOTAL_TOLERANCE;
  const allAuto = rows.length > 0 && rows.every((row) => row.status === 'complete_auto');
  const allManual = rows.length > 0 && rows.every((row) => row.status === 'complete_manual');
  if (balanced) return allAuto ? 'complete_auto' : 'complete_manual';
  if (allManual) return 'complete_manual';
  return 'partially_complete';
};
const createEmptyGroup = (row) => ({
  groupKey: createGroupKey(row),
  groupId: row.groupId,
  status: row.status,
  sortDate: row.date,
  sortTime: row.time,
  leftRows: [],
  rightRows: [],
  hasRemainRow: false,
  isMapped: Boolean(row.groupId),
  highlight: {
    hasRemain: false,
    hasUnmapped: false,
    amountMismatch: false
  },
  totalLeftAmount: 0,
  totalRightAmount: 0,
  balanceAmount: 0
});
const finalizeGroup = (group) => {
  const rows = [...group.leftRows, ...group.rightRows];
  group.status = resolveGroupStatus(rows, group.totalLeftAmount, group.totalRightAmount);
  group.hasRemainRow = rows.some((row) => row.isRemain);
  group.isMapped = rows.some((row) => row.isMapped);
  group.highlight = {
    hasRemain: group.hasRemainRow,
    hasUnmapped: rows.some((row) => !row.isMapped),
    amountMismatch:
      group.totalLeftAmount > 0 &&
      group.totalRightAmount > 0 &&
      Math.abs(group.totalLeftAmount - group.totalRightAmount) > PAYMENT_TOTAL_TOLERANCE
  };
  group.balanceAmount = group.totalLeftAmount - group.totalRightAmount;
  rows.forEach((row, index) => {
    row.isFirstInGroup = index === 0;
  });
  return group;
};
const groupRows = (rows) => {
  const groupMap = new Map();
  rows.forEach((row) => {
    const key = createGroupKey(row);
    const group = groupMap.get(key) ?? createEmptyGroup(row);
    if (row.side === 'left') {
      group.leftRows.push(row);
      group.totalLeftAmount += row.amount;
    } else {
      group.rightRows.push(row);
      group.totalRightAmount += row.amount;
    }
    if (!group.sortDate || (row.date && row.date > group.sortDate)) {
      group.sortDate = row.date;
      group.sortTime = row.time;
    } else if (row.date === group.sortDate && row.time && (!group.sortTime || row.time > group.sortTime)) {
      group.sortTime = row.time;
    }
    groupMap.set(key, group);
  });
  return [...groupMap.values()].map(finalizeGroup);
};
const sortGroups = (groups) =>
  groups.sort((a, b) => {
    const statusDiff = statusRank[a.status] - statusRank[b.status];
    if (statusDiff !== 0) return statusDiff;
    const aHasLeftRows = a.leftRows.length > 0;
    const bHasLeftRows = b.leftRows.length > 0;
    if (aHasLeftRows !== bHasLeftRows) return aHasLeftRows ? -1 : 1;
    const dateDiff = String(b.sortDate ?? '').localeCompare(String(a.sortDate ?? ''));
    if (dateDiff !== 0) return dateDiff;
    return String(b.sortTime ?? '').localeCompare(String(a.sortTime ?? ''));
  });
const buildSections = (groups) =>
  PAYMENT_STATUSES.map((status) => {
    const statusGroups = groups.filter((group) => group.status === status);
    return {
      status,
      label: statusLabels[status],
      count: statusGroups.length,
      groups: statusGroups
    };
  }).filter((section) => section.count > 0);
const addCommonSearchConditions = (conditions, filters, fields) => {
  if (filters.company && fields.company) {
    conditions.push(sql`${fields.company} like ${`%${filters.company}%`}`);
  }
  if (filters.phone && fields.phone) {
    conditions.push(sql`replace(coalesce(${fields.phone}, ''), '-', '') like ${`%${filters.phone}%`}`);
  }
  if (filters.amount !== null && fields.amount) {
    conditions.push(sql`${fields.amount} = ${filters.amount}`);
  }
  if (filters.approvalNo && fields.approvalNo) {
    conditions.push(sql`${fields.approvalNo} like ${`%${filters.approvalNo}%`}`);
  }
};
const toSqlNumberList = (ids) =>
  sql.join(
    ids.map((id) => sql`${id}`),
    sql`, `
  );
const fetchPaymentRowsByGroupIds = async ({ groupIds, taxDateExpr, taxAmountExpr, taxStatusExpr }) => {
  if (groupIds.length === 0) return [];
  const groupIdList = toSqlNumberList(groupIds);
  const orderTotalExpr = sql`coalesce((
    select sum(coalesce(od.unit_price, 0) * coalesce(od.quantity, 0))
    from dandorak_order_detail od
    where od.header_id = oh.id
  ), 0)`;
  const result = await db.execute(sql`
    select * from (
      select
        'quote' as source_type,
        q.id as source_id,
        'left' as side,
        m.group_id,
        m.id as map_id,
        1 as is_mapped,
        0 as is_remain,
        null as remain_source_type,
        null as remain_status,
        q.status,
        date_format(convert_tz(oh.order_date, '+00:00', '+09:00'), '%Y-%m-%d') as row_date,
        date_format(convert_tz(oh.order_date, '+00:00', '+09:00'), '%H:%i:%s') as row_time,
        null as written_date,
        coalesce(q.client_name, q.title, oh.title) as company,
        coalesce(q.phone, oh.phone) as phone,
        null as approval_no,
        coalesce(q.final_amount, 0) as amount,
        oh.id as order_header_id,
        ${orderTotalExpr} as order_total_amount
      from dandorak_payment_order_map m
      inner join dandorak_quote_header q on q.id = m.quote_id
      inner join dandorak_order_header oh on oh.id = q.order_header_id
      where m.group_id in (${groupIdList})

      union all

      select
        'card' as source_type,
        c.id as source_id,
        'right' as side,
        m.group_id,
        m.id as map_id,
        1 as is_mapped,
        0 as is_remain,
        null as remain_source_type,
        null as remain_status,
        c.status,
        date_format(c.transaction_date, '%Y-%m-%d') as row_date,
        date_format(c.transaction_time, '%H:%i:%s') as row_time,
        null as written_date,
        c.card_company as company,
        c.card_number as phone,
        c.approval_no,
        coalesce(c.approval_amount, 0) as amount,
        null as order_header_id,
        null as order_total_amount
      from dandorak_payment_order_map m
      inner join card_approval_details c on c.id = m.card_id
      where m.group_id in (${groupIdList})

      union all

      select
        'tax' as source_type,
        t.id as source_id,
        'right' as side,
        m.group_id,
        m.id as map_id,
        1 as is_mapped,
        0 as is_remain,
        null as remain_source_type,
        null as remain_status,
        ${taxStatusExpr} as status,
        date_format(${taxDateExpr}, '%Y-%m-%d') as row_date,
        null as row_time,
        date_format(t.write_date, '%Y-%m-%d') as written_date,
        coalesce(t.customer_company_name, t.supplier_company_name) as company,
        coalesce(t.customer_biz_no, t.supplier_biz_no) as phone,
        t.approval_no,
        ${taxAmountExpr} as amount,
        null as order_header_id,
        null as order_total_amount
      from dandorak_payment_order_map m
      inner join tax_invoice_sales t on t.id = m.tax_id
      where m.group_id in (${groupIdList})

      union all

      select
        'remain' as source_type,
        r.id as source_id,
        case when r.source_table = 'quote' then 'left' else 'right' end as side,
        m.group_id,
        m.id as map_id,
        1 as is_mapped,
        1 as is_remain,
        r.source_table as remain_source_type,
        r.status as remain_status,
        case when r.status = 'complete' then 'complete_manual' else 'initial' end as status,
        date_format(r.created_at, '%Y-%m-%d') as row_date,
        date_format(r.created_at, '%H:%i:%s') as row_time,
        null as written_date,
        concat(_utf8mb4'잔여-' collate utf8mb4_unicode_ci, convert(r.source_table using utf8mb4) collate utf8mb4_unicode_ci) as company,
        convert(cast(r.source_id as char) using utf8mb4) collate utf8mb4_unicode_ci as phone,
        convert(cast(r.source_id as char) using utf8mb4) collate utf8mb4_unicode_ci as approval_no,
        coalesce(r.amount, 0) as amount,
        null as order_header_id,
        null as order_total_amount
      from dandorak_payment_order_map m
      inner join settle_remained r on r.id = m.remain_id
      where m.group_id in (${groupIdList})
    ) group_rows
  `);
  return toRows(result);
};
async function fetchPaymentManagementGroups(input) {
  const filters = normalizePaymentManagementFilters(input);
  const taxColumns = await getTableColumns('tax_invoice_sales');
  const taxDateExpr = getTaxDateExpression(taxColumns);
  const taxAmountExpr = getTaxAmountExpression(taxColumns);
  const taxStatusExpr = getTaxStatusExpression(taxColumns);
  const taxCancelCondition = getTaxCancelCondition(taxColumns);
  const quoteDateRange = kstDateRangeToUtc(filters.from, filters.to);
  const remainToExclusive = addDays(filters.to, 1);
  const orderTotalExpr = sql`coalesce((
    select sum(coalesce(od.unit_price, 0) * coalesce(od.quantity, 0))
    from dandorak_order_detail od
    where od.header_id = oh.id
  ), 0)`;
  const quoteConditions = [
    sql`oh.order_date >= ${quoteDateRange.fromUtc} and oh.order_date < ${quoteDateRange.toUtcExclusive}`,
    sql`coalesce(oh.cancel_yn, 0) = 0`
  ];
  addCommonSearchConditions(quoteConditions, filters, {
    company: sql`concat_ws(' ', q.title, q.client_name)`,
    phone: sql`coalesce(q.phone, oh.phone)`
  });
  if (filters.amount !== null) {
    quoteConditions.push(sql`(
      coalesce(q.final_amount, 0) = ${filters.amount}
      or ${orderTotalExpr} = ${filters.amount}
    )`);
  }
  const cardConditions = [
    sql`c.transaction_date between ${filters.from} and ${filters.to}`,
    sql`coalesce(c.cancel_yn, 0) = 0`
  ];
  addCommonSearchConditions(cardConditions, filters, {
    company: sql`c.card_company`,
    phone: sql`c.card_number`,
    amount: sql`coalesce(c.approval_amount, 0)`,
    approvalNo: sql`c.approval_no`
  });
  const taxConditions = [sql`${taxDateExpr} between ${filters.from} and ${filters.to}`, taxCancelCondition];
  addCommonSearchConditions(taxConditions, filters, {
    company: sql`concat_ws(' ', t.customer_company_name, t.supplier_company_name)`,
    phone: sql`concat_ws(' ', t.customer_biz_no, t.supplier_biz_no)`,
    amount: taxAmountExpr,
    approvalNo: sql`t.approval_no`
  });
  const remainConditions = [sql`r.created_at >= ${filters.from} and r.created_at < ${remainToExclusive}`];
  addCommonSearchConditions(remainConditions, filters, {
    amount: sql`coalesce(r.amount, 0)`,
    approvalNo: sql`cast(r.source_id as char)`,
    company: sql`r.source_table`
  });
  const result = await db.execute(sql`
    select * from (
      select
        'quote' as source_type,
        q.id as source_id,
        'left' as side,
        m.group_id,
        m.id as map_id,
        case when m.id is null then 0 else 1 end as is_mapped,
        0 as is_remain,
        null as remain_source_type,
        null as remain_status,
        q.status,
        date_format(convert_tz(oh.order_date, '+00:00', '+09:00'), '%Y-%m-%d') as row_date,
        date_format(convert_tz(oh.order_date, '+00:00', '+09:00'), '%H:%i:%s') as row_time,
        null as written_date,
        coalesce(q.client_name, q.title, oh.title) as company,
        coalesce(q.phone, oh.phone) as phone,
        null as approval_no,
        coalesce(q.final_amount, 0) as amount,
        oh.id as order_header_id,
        ${orderTotalExpr} as order_total_amount
      from dandorak_quote_header q
      inner join dandorak_order_header oh on oh.id = q.order_header_id
      left join dandorak_payment_order_map m on m.quote_id = q.id
      where ${sql.join(quoteConditions, sql` and `)}

      union all

      select
        'card' as source_type,
        c.id as source_id,
        'right' as side,
        m.group_id,
        m.id as map_id,
        case when m.id is null then 0 else 1 end as is_mapped,
        0 as is_remain,
        null as remain_source_type,
        null as remain_status,
        c.status,
        date_format(c.transaction_date, '%Y-%m-%d') as row_date,
        date_format(c.transaction_time, '%H:%i:%s') as row_time,
        null as written_date,
        c.card_company as company,
        c.card_number as phone,
        c.approval_no,
        coalesce(c.approval_amount, 0) as amount,
        null as order_header_id,
        null as order_total_amount
      from card_approval_details c
      left join dandorak_payment_order_map m on m.card_id = c.id
      where ${sql.join(cardConditions, sql` and `)}

      union all

      select
        'tax' as source_type,
        t.id as source_id,
        'right' as side,
        m.group_id,
        m.id as map_id,
        case when m.id is null then 0 else 1 end as is_mapped,
        0 as is_remain,
        null as remain_source_type,
        null as remain_status,
        ${taxStatusExpr} as status,
        date_format(${taxDateExpr}, '%Y-%m-%d') as row_date,
        null as row_time,
        date_format(t.write_date, '%Y-%m-%d') as written_date,
        coalesce(t.customer_company_name, t.supplier_company_name) as company,
        coalesce(t.customer_biz_no, t.supplier_biz_no) as phone,
        t.approval_no,
        ${taxAmountExpr} as amount,
        null as order_header_id,
        null as order_total_amount
      from tax_invoice_sales t
      left join dandorak_payment_order_map m on m.tax_id = t.id
      where ${sql.join(taxConditions, sql` and `)}

      union all

      select
        'remain' as source_type,
        r.id as source_id,
        case when r.source_table = 'quote' then 'left' else 'right' end as side,
        m.group_id,
        m.id as map_id,
        case when m.id is null then 0 else 1 end as is_mapped,
        1 as is_remain,
        r.source_table as remain_source_type,
        r.status as remain_status,
        case when r.status = 'complete' then 'complete_manual' else 'initial' end as status,
        date_format(r.created_at, '%Y-%m-%d') as row_date,
        date_format(r.created_at, '%H:%i:%s') as row_time,
        null as written_date,
        concat(_utf8mb4'잔여-' collate utf8mb4_unicode_ci, convert(r.source_table using utf8mb4) collate utf8mb4_unicode_ci) as company,
        convert(cast(r.source_id as char) using utf8mb4) collate utf8mb4_unicode_ci as phone,
        convert(cast(r.source_id as char) using utf8mb4) collate utf8mb4_unicode_ci as approval_no,
        coalesce(r.amount, 0) as amount,
        null as order_header_id,
        null as order_total_amount
      from settle_remained r
      left join dandorak_payment_order_map m on m.remain_id = r.id
      where ${sql.join(remainConditions, sql` and `)}
    ) union_rows
  `);
  const matchedRows = toRows(result);
  const matchedGroupIds = [
    ...new Set(matchedRows.map((row) => toNullableNumber(row.group_id)).filter((groupId) => groupId != null))
  ];
  const hydratedGroupRows = await fetchPaymentRowsByGroupIds({
    groupIds: matchedGroupIds,
    taxDateExpr,
    taxAmountExpr,
    taxStatusExpr
  });
  const standaloneRows = matchedRows.filter((row) => toNullableNumber(row.group_id) == null);
  const allGroups = sortGroups(groupRows([...standaloneRows, ...hydratedGroupRows].map(mapRawRow))).filter(
    (group) => filters.status === 'all' || group.status === filters.status
  );
  const pagedGroups = allGroups.slice(filters.offset, filters.offset + filters.limit);
  return {
    data: buildSections(pagedGroups),
    count: allGroups.length,
    page: {
      limit: filters.limit,
      offset: filters.offset,
      hasMore: filters.offset + filters.limit < allGroups.length
    },
    filters,
    statusOrder: [...PAYMENT_STATUSES]
  };
}
export { PaymentManagementValidationError, fetchPaymentManagementGroups };
