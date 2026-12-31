// Schedule and deduplication policy from dandorak_web e8514ac, lib/scheduled-push-service.mjs.
import { expect } from '../resources/input.js';
export const targets = {
  ORDER_CONFIRMED_CUSTOMER: 'CUSTOMER',
  NEAR_DATE_ORDER_CREATED_ADMIN: 'ADMIN',
  ORDER_UPDATED_CUSTOMER: 'CUSTOMER',
  NEAR_DATE_ORDER_UPDATED_ADMIN: 'ADMIN',
  ORDER_CANCELLED_CUSTOMER: 'CUSTOMER',
  NEAR_DATE_ORDER_CANCELLED_ADMIN: 'ADMIN',
  DRIVER_ASSIGNED_CUSTOMER: 'CUSTOMER',
  PAYMENT_COMPLETED_CUSTOMER: 'CUSTOMER',
  LEDGER_UPDATED_USER: 'LEDGER_USER',
  QUOTE_UPDATED_CUSTOMER: 'CUSTOMER',
  TOMORROW_ORDER_REMINDER_CUSTOMER: 'CUSTOMER',
  PENALTY_NOTICE_CUSTOMER: 'CUSTOMER',
  DEPOSIT_PENDING_ADMIN: 'ADMIN',
  PAYMENT_REQUEST_DAILY_ADMIN: 'ADMIN',
  PAYMENT_REQUEST_IMMINENT_ADMIN: 'ADMIN'
};
export const SEOUL_TIME_ZONE = 'Asia/Seoul';

export const dailyDedup = (type, date) => `${type}:${date.replaceAll('-', '')}`;
export const imminentDedup = (id, requestedAt) =>
  `PAYMENT_REQUEST_IMMINENT:${id}:${requestedAt.replace(/\D/g, '')}`;
export const reminderDedupKey = (orderId, batchDate) =>
  `TOMORROW_ORDER_REMINDER:${orderId}:${batchDate.replaceAll('-', '')}`;

const partsFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: SEOUL_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23'
});

export function seoulParts(now) {
  const parts = Object.fromEntries(partsFormatter.formatToParts(now).map(({ type, value }) => [type, value]));
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    time: `${parts.hour}:${parts.minute}:${parts.second}`,
    hour: Number(parts.hour),
    minute: Number(parts.minute)
  };
}

export function isDailyScheduleDue(now, hour, minute) {
  const current = seoulParts(now);
  return current.hour > hour || (current.hour === hour && current.minute >= minute);
}

// requested_at is stored and displayed as a Korean wall-clock value without DB timezone conversion.
export function paymentRequestedAtInstant(value) {
  const normalized = value.trim().replace(' ', 'T');
  return new Date(`${normalized}${/[zZ]|[+-]\d\d:\d\d$/.test(normalized) ? '' : '+09:00'}`);
}

export function isTimedRequestDue(requestedAt, now) {
  if (!requestedAt) return false;
  const match = requestedAt.match(/(?:T|\s)(\d{2}):(\d{2})/);
  if (!match || (match[1] === '00' && match[2] === '00')) return false;
  const target = paymentRequestedAtInstant(requestedAt);
  if (Number.isNaN(target.getTime())) return false;
  const minutes = (target.getTime() - now.getTime()) / 60_000;
  return minutes > 0 && minutes <= 10;
}

export function paymentRequestNeedsWork(row) {
  const requiresOfficeWork =
    row.paymentMethod === 'CARD_ONLINE' || ['TAX_INVOICE', 'CASH_RECEIPT'].includes(row.receiptType);
  if (!requiresOfficeWork) return false;
  return (
    !Boolean(row.completedYn) ||
    (['TAX_INVOICE', 'CASH_RECEIPT'].includes(row.receiptType) && !Boolean(row.taxCompletedYn))
  );
}

const atSeoul = (date, daysBefore, hour) => {
  const base = new Date(`${date}T00:00:00+09:00`);
  base.setUTCDate(base.getUTCDate() - daysBefore);
  return new Date(base.getTime() + hour * 3_600_000);
};

export function resolvePenaltyPolicy(total, orderDate, now) {
  let freeDays;
  let fullDays;
  let fullHour = 15;
  if (total <= 1_000_000) {
    freeDays = 1;
    fullDays = 0;
    fullHour = 0;
  } else if (total <= 5_000_000) {
    freeDays = 3;
    fullDays = 1;
  } else if (total <= 10_000_000) {
    freeDays = 5;
    fullDays = 3;
  } else return null;
  const freeEnd = atSeoul(orderDate, freeDays, 15);
  const fullAt = atSeoul(orderDate, fullDays, fullHour);
  const stage = now < freeEnd ? 'FREE' : now < fullAt ? 'PENALTY_20' : 'PENALTY_100';
  const rate = stage === 'PENALTY_20' ? 20 : stage === 'PENALTY_100' ? 100 : 0;
  return {
    stage,
    freeEnd,
    fullAt,
    rate,
    penaltyAmount: Math.round((total * rate) / 100),
    nextChangeAt: stage === 'PENALTY_20' ? fullAt : null
  };
}

export const penaltyDedupKey = (orderId, stage, effectiveAt) =>
  `PENALTY_NOTICE:${orderId}:${stage === 'PENALTY_20' ? 20 : 100}:${effectiveAt.toISOString().replace(/\D/g, '').slice(0, 14)}`;

const formatMoney = (value) => Math.round(value).toLocaleString('ko-KR');
const formatSeoul = (date) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: SEOUL_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  })
    .format(date)
    .replace(',', '');
const tomorrowOf = (date) => {
  const value = new Date(`${date}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + 1);
  return value.toISOString().slice(0, 10);
};

export async function runScheduledPushJobs(repository, now) {
  const today = seoulParts(now).date;
  const results = [];
  const run = async (task, operation) => {
    repository.reset();
    const created = await operation();
    results.push({ task, created, ...repository.stats() });
  };
  await run('PAYMENT_REQUEST_IMMINENT_ADMIN', async () => {
    let created = 0;
    for (const row of await repository.imminentPaymentRequests(now)) {
      if (!paymentRequestNeedsWork(row) || !isTimedRequestDue(row.requestedAt, now)) continue;

      const result = await repository.enqueue({
        ruleCode: 'PAYMENT_REQUEST_IMMINENT_ADMIN',
        variables: {
          order_id: row.orderId,
          order_date: row.orderDate,
          title: row.title ?? '',
          requested_at: row.requestedAt
        },
        referenceType: 'PAYMENT_REQUEST',
        referenceId: row.id,
        orderId: row.orderId,
        payload: { payment_request_id: row.id, order_id: row.orderId },
        dedupKey: imminentDedup(row.id, row.requestedAt)
      });
      if (result.created) created++;
    }
    return created;
  });
  if (isDailyScheduleDue(now, 11, 30))
    await run('PAYMENT_REQUEST_DAILY_ADMIN', async () => {
      const count = new Set(
        (await repository.paymentRequests(today)).filter(paymentRequestNeedsWork).map((row) => row.orderId)
      ).size;
      if (!count) return 0;
      return Number(
        (
          await repository.enqueue({
            ruleCode: 'PAYMENT_REQUEST_DAILY_ADMIN',
            variables: { count },
            referenceType: 'PAYMENT_REQUEST_DAILY',
            dedupKey: dailyDedup('PAYMENT_REQUEST_DAILY', today)
          })
        ).created
      );
    });
  if (isDailyScheduleDue(now, 14, 0))
    await run('DEPOSIT_PENDING_ADMIN', async () => {
      const count = await repository.pendingDepositCount();
      if (!count) return 0;
      return Number(
        (
          await repository.enqueue({
            ruleCode: 'DEPOSIT_PENDING_ADMIN',
            variables: { count },
            referenceType: 'DEPOSIT_PENDING',
            dedupKey: dailyDedup('DEPOSIT_PENDING', today)
          })
        ).created
      );
    });
  if (isDailyScheduleDue(now, 15, 0)) {
    await run('TOMORROW_ORDER_REMINDER_CUSTOMER', async () =>
      enqueueOrders(await repository.tomorrowOrders(tomorrowOf(today)), async (row) =>
        repository.enqueue({
          ruleCode: 'TOMORROW_ORDER_REMINDER_CUSTOMER',
          targetKey: row.phone,
          variables: {
            arrival_at: row.arrivalAt,
            title: row.title ?? '',
            address: row.address ?? '',
            items: row.items ?? '',
            order_id: row.id
          },
          referenceType: 'ORDER',
          referenceId: row.id,
          orderId: row.id,
          payload: { order_id: row.id, open_modal: true },
          dedupKey: reminderDedupKey(row.id, today)
        })
      )
    );
    await run('PENALTY_NOTICE_CUSTOMER', async () => {
      let created = 0;
      for (const row of await repository.penaltyOrders(today)) {
        if (!row.phone) continue;
        const policy = resolvePenaltyPolicy(Number(row.totalAmount), row.orderDate, now);
        if (!policy || policy.stage === 'FREE') continue;
        const effectiveAt = policy.stage === 'PENALTY_20' ? policy.freeEnd : policy.fullAt;
        const next = policy.nextChangeAt
          ? `다음 위약금 정책 변경 시점은 ${formatSeoul(policy.nextChangeAt)} 입니다.`
          : '현재 최종 위약금 구간입니다.';

        const result = await repository.enqueue({
          ruleCode: 'PENALTY_NOTICE_CUSTOMER',
          targetKey: row.phone,
          variables: {
            order_summary: `'${row.orderDate}-${row.totalQty}개-${formatMoney(row.totalAmount)}원'`,
            penalty_amount: formatMoney(policy.penaltyAmount),
            next_change_message: next
          },
          referenceType: 'ORDER',
          referenceId: row.id,
          orderId: row.id,
          payload: {
            order_id: row.id,
            penalty_stage: policy.stage,
            total_amount: Number(row.totalAmount),
            open_modal: true
          },
          dedupKey: penaltyDedupKey(row.id, policy.stage, effectiveAt)
        });
        if (result.created) created++;
      }
      return created;
    });
  }
  return results;
}

async function enqueueOrders(orders, enqueue) {
  let created = 0;
  for (const row of orders) {
    if (!row.phone) continue;
    if ((await enqueue(row)).created) created++;
  }
  return created;
}

export const render = (template, variables) =>
  template.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, key) => {
    if (!Object.hasOwn(variables, key) || variables[key] === undefined || variables[key] === null)
      expect(false, 'INVALID_TEMPLATE', 422);
    return String(variables[key]);
  });

const sqlTime = (date) => {
  const { date: day, time } = seoulParts(date);
  return day + ' ' + time;
};
export async function repository(c) {
  const query = async (sql, args = []) => (await c.query(sql, args))[0];
  const rows = await query(
    `SELECT r.rule_code ruleCode,r.id ruleId,r.template_id templateId,r.target_type targetType,r.enabled_yn ruleEnabled,t.enabled_yn templateEnabled,t.template_code templateCode,t.title_template titleTemplate,t.body_template bodyTemplate,t.target_url_template targetUrlTemplate FROM push_rules r LEFT JOIN push_templates t ON t.id=r.template_id WHERE r.rule_code IN (?)`,
    [Object.keys(targets)]
  );
  const rules = new Map(rows.map((r) => [r.ruleCode, r]));
  let counts = { targets: 0, errors: 0 };
  const paymentSelect = `select p.id,p.order_id orderId,date_format(convert_tz(h.order_date,'+00:00','+09:00'),'%Y-%m-%d %H:%i') orderDate,h.title,date_format(p.requested_at,'%Y-%m-%d %H:%i:%s') requestedAt,p.completed_yn completedYn,p.tax_completed_yn taxCompletedYn,p.payment_method paymentMethod,p.receipt_type receiptType from order_payment_request p join dandorak_order_header h on h.id=p.order_id where coalesce(h.cancel_yn,0)<>1`;
  const orderRows = (condition, parameter) =>
    query(
      `select h.id,h.phone,date_format(convert_tz(h.order_date,'+00:00','+09:00'),'%Y-%m-%d') orderDate,date_format(convert_tz(h.order_date,'+00:00','+09:00'),'%m-%d %H:%i') arrivalAt,h.title,trim(concat_ws(' ',coalesce(h.roadAddress,h.address),h.detailedAddress)) address,coalesce(sum(case when i.item_type='PRODUCT' then d.quantity else 0 end),0) totalQty,coalesce(sum(d.quantity*coalesce(d.unit_price,i.price,0)),0) totalAmount,group_concat(concat(coalesce(d.menu_name,i.name),' ',d.quantity,'개') order by d.id separator '\n') items from dandorak_order_header h left join dandorak_order_detail d on d.header_id=h.id left join dandorak_item i on i.id=d.item_id where coalesce(h.cancel_yn,0)<>1 and ${condition} group by h.id,h.phone,h.order_date,h.title,h.address,h.roadAddress,h.detailedAddress order by h.id`,
      [parameter]
    );
  return {
    reset: () => {
      counts = { targets: 0, errors: 0 };
    },
    stats: () => counts,
    rules,
    paymentRequests: (date) =>
      query(
        `${paymentSelect} and date(coalesce(p.requested_at,convert_tz(h.order_date,'+00:00','+09:00')))=?`,
        [date]
      ),
    imminentPaymentRequests: (now) =>
      query(`${paymentSelect} and p.requested_at>? and p.requested_at<=?`, [
        sqlTime(now),
        sqlTime(new Date(now.getTime() + 600_000))
      ]),
    async pendingDepositCount() {
      const rows = await query("select count(*) count from deposit_requests where status='PENDING'");
      return Number(rows[0]?.count ?? 0);
    },
    tomorrowOrders: (date) => orderRows("date(convert_tz(h.order_date,'+00:00','+09:00'))=?", date),
    penaltyOrders: (date) => orderRows("date(convert_tz(h.order_date,'+00:00','+09:00'))>=?", date),
    async enqueue(input) {
      counts.targets++;
      const rule = rules.get(input.ruleCode);
      if (!rule || !rule.ruleEnabled || !rule.templateEnabled)
        return { created: false, reason: 'RULE_DISABLED_OR_MISSING' };
      if (rule.targetType !== targets[input.ruleCode] || (rule.targetType !== 'ADMIN' && !input.targetKey)) {
        counts.errors++;
        return { created: false, reason: 'INVALID_TARGET' };
      }
      let title, body, targetUrl;
      try {
        title = render(rule.titleTemplate, input.variables);
        body = render(rule.bodyTemplate, input.variables);
        targetUrl = rule.targetUrlTemplate ? render(rule.targetUrlTemplate, input.variables) : null;
        const orderId = Number(input.orderId);
        if (
          input.payload?.open_modal === true &&
          Number.isSafeInteger(orderId) &&
          orderId > 0 &&
          (rule.targetType === 'ADMIN' || rule.targetType === 'CUSTOMER')
        ) {
          const pathname = rule.targetType === 'ADMIN' ? '/dashboard' : '/customer';
          const deepLink = new URL(targetUrl || pathname, 'https://dandorak.invalid');
          deepLink.searchParams.set('orderId', String(orderId));
          targetUrl = `${deepLink.pathname}${deepLink.search}${deepLink.hash}`;
        }
      } catch {
        counts.errors++;
        return { created: false, reason: 'INVALID_TEMPLATE' };
      }
      const payload = { ...(input.payload ?? {}), push_type: rule.templateCode, targetUrl };
      try {
        await query(
          `insert into push_jobs(rule_id,template_id,target_type,target_key,reference_type,reference_id,order_id,title,body,target_url,payload_json,scheduled_at,status,dedup_key) values(?,?,?,?,?,?,?,?,?,?,?,now(),'READY',?)`,
          [
            rule.ruleId,
            rule.templateId,
            rule.targetType,
            input.targetKey ?? null,
            input.referenceType ?? null,
            input.referenceId ?? null,
            input.orderId ?? null,
            title,
            body,
            targetUrl,
            JSON.stringify(payload),
            input.dedupKey
          ]
        );
        return { created: true };
      } catch (error) {
        if (error?.code === 'ER_DUP_ENTRY') return { created: false, reason: 'DUPLICATE' };
        throw error;
      }
    }
  };
}
