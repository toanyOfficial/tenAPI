import {
  Body,
  ConflictException,
  Controller,
  Get,
  Injectable,
  Post,
  Query,
  Req,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { createHash, randomBytes } from 'node:crypto';
import { RequestWithId } from '../../common/http';
import { SqlSession } from '../../database/mysql';
import { JsonValue } from '../domain/idempotency';
import { BusinessRepository, project, Row } from './repository';
import { BusinessCommands } from './commands';
import { Contract } from './contract';
import { AvailabilityRepository } from './availability.repository';
import { OrderService } from './orders';
import { actor, admin, date, id, parse, sqlTime, z } from './validation';
import { detailFields, detailView, mutationSchema, orderFields, orderView } from './views';
const empty = z.object({}).strict();
const period = z.object({ startDate: date }).strict();
const range = z
  .object({ startDate: date, endDate: date })
  .strict()
  .refine(
    (x) =>
      x.endDate >= x.startDate && Date.parse(x.endDate) - Date.parse(x.startDate) <= 27 * 86400000
  );
const targets = z.array(z.object({ order: orderView, items: z.array(detailView) }).strict());
const generation = mutationSchema(
  z.object({ created: z.number(), existing: z.number(), skipped: z.number() }).strict()
);
const local = (now = new Date()) => new Date(now.getTime() + 9 * 3600000).toISOString();
const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const recipient = z.object({ subscriptionId: z.string(), fcmToken: z.string() }).strict();
const claimed = z
  .object({
    jobId: z.string(),
    leaseToken: z.string(),
    title: z.string(),
    body: z.string(),
    targetUrl: z.string().nullable(),
    payloadJson: z.string().nullable(),
    recipients: z.array(recipient),
  })
  .strict();
const ack = z
  .object({
    jobId: id,
    leaseToken: z.string().regex(/^[a-f0-9]{32}\.[a-f0-9]{64}$/),
    results: z
      .array(
        z
          .object({
            subscriptionId: id,
            status: z.enum(['SENT', 'FAILED', 'EXPIRED']),
            httpStatus: z.number().int().min(100).max(599).nullable().optional(),
            errorCode: z
              .string()
              .regex(/^[A-Z0-9_-]{1,100}$/)
              .nullable()
              .optional(),
          })
          .strict()
      )
      .max(500),
  })
  .strict();
@Injectable()
export class JobClock {
  now() {
    return new Date();
  }
}
@Injectable()
export class DataJobsService {
  constructor(
    private readonly repo: BusinessRepository,
    private readonly commands: BusinessCommands,
    private readonly availability: AvailabilityRepository,
    private readonly orders: OrderService,
    private readonly clock: JobClock
  ) {}
  async nextDay(r: RequestWithId) {
    return this.targetData(r, local(new Date(this.clock.now().getTime() + 86400000)).slice(0, 10));
  }
  async monthly(r: RequestWithId, start: string) {
    admin(r);
    const result = [];
    for (let i = 0; i < 28; i++) {
      const day = new Date(Date.parse(start) + i * 86400000).toISOString().slice(0, 10);
      const data = await this.orders.daily(r, day);
      const employees = await this.repo.rows(
        'SELECT e.id,e.name,s.role FROM dandorak_schedule s JOIN dandorak_employee e ON e.id=s.employee_id WHERE s.date=? ORDER BY e.id',
        [day]
      );
      result.push({
        date: day,
        orderCount: data.orders.length,
        itemQuantities: data.itemQuantities,
        quoteTotal: data.quoteTotal,
        employees: employees.map((x) => ({
          id: String(x.id),
          name: String(x.name ?? ''),
          role: Number(x.role),
        })),
      });
    }
    return result;
  }
  async targetData(r: RequestWithId, day: string, sql?: SqlSession) {
    admin(r);
    const headers = await this.repo.rows(
      'SELECT * FROM dandorak_order_header WHERE cancel_yn=0 AND order_date>=DATE_SUB(?,INTERVAL 9 HOUR) AND order_date<DATE_ADD(DATE_SUB(?,INTERVAL 9 HOUR),INTERVAL 1 DAY) ORDER BY id LIMIT 501',
      [day, day],
      sql
    );
    if (headers.length > 500) throw new UnprocessableEntityException();
    const results = [];
    for (const h of headers)
      results.push({
        order: project(h, orderFields),
        items: (
          await this.repo.rows(
            'SELECT * FROM dandorak_order_detail WHERE header_id=? ORDER BY id',
            [h.id],
            sql
          )
        ).map((d) => project(d, detailFields)),
      });
    return results;
  }
  async generate(r: RequestWithId, job: 'JOB-003' | 'JOB-004' | 'JOB-005' | 'JOB-006') {
    admin(r);
    return this.commands.execute(
      r,
      job,
      'jobs/' + job,
      {},
      async () => admin(r),
      async (tx) => {
        await tx.sql.advisoryLock('tenapi:' + job);
        const now = this.clock.now(),
          kst = local(now),
          today = kst.slice(0, 10),
          tomorrow = local(new Date(now.getTime() + 86400000)).slice(0, 10),
          minutes = Number(kst.slice(11, 13)) * 60 + Number(kst.slice(14, 16));
        if (
          (job === 'JOB-004' && minutes < 690) ||
          (['JOB-005', 'JOB-006'].includes(job) && minutes < 900)
        )
          return { created: 0, existing: 0, skipped: 1 };
        const code = {
          'JOB-003': 'PAYMENT_REQUEST_IMMINENT_ADMIN',
          'JOB-004': 'PAYMENT_REQUEST_DAILY_ADMIN',
          'JOB-005': 'TOMORROW_ORDER_REMINDER_CUSTOMER',
          'JOB-006': 'PENALTY_NOTICE_CUSTOMER',
        }[job];
        const rules = await this.repo.rows(
          'SELECT r.*,t.title_template,t.body_template,t.target_url_template FROM push_rules r JOIN push_templates t ON t.id=r.template_id WHERE r.rule_code=? AND r.enabled_yn=1 AND t.enabled_yn=1',
          [code],
          tx.sql
        );
        if (rules.length !== 1) return { created: 0, existing: 0, skipped: 1 };
        const rule = rules[0]!;
        const expected = job === 'JOB-003' || job === 'JOB-004' ? 'ADMIN' : 'CUSTOMER';
        if (rule.target_type !== expected) throw new ConflictException();
        const tasks: Array<{
          key: string;
          target: string | null;
          reference: string;
          referenceId: string | null;
          orderId: string | null;
          variables: Record<string, string>;
          payload: JsonValue;
        }> = [];
        const pending =
          "h.cancel_yn=0 AND (p.completed_yn=0 OR (p.receipt_type<>'NONE' AND p.tax_completed_yn=0))";
        if (job === 'JOB-003') {
          const rows = await this.repo.rows(
            'SELECT p.id,p.order_id,p.requested_at,h.title,h.order_date FROM order_payment_request p JOIN dandorak_order_header h ON h.id=p.order_id WHERE ' +
              pending +
              ' AND p.requested_at>? AND p.requested_at<=? ORDER BY p.id LIMIT 501',
            [
              kst.slice(0, 19).replace('T', ' '),
              local(new Date(now.getTime() + 600000))
                .slice(0, 19)
                .replace('T', ' '),
            ],
            tx.sql
          );
          if (rows.length > 500) throw new UnprocessableEntityException();
          for (const row of rows)
            tasks.push({
              key: code + ':' + row.id + ':' + row.requested_at,
              target: null,
              reference: 'PAYMENT_REQUEST',
              referenceId: String(row.id),
              orderId: String(row.order_id),
              variables: {
                order_id: String(row.order_id),
                order_date: String(row.order_date),
                title: String(row.title ?? ''),
                requested_at: String(row.requested_at),
              },
              payload: { payment_request_id: String(row.id), order_id: String(row.order_id) },
            });
        }
        if (job === 'JOB-004') {
          const rows = await this.repo.rows(
            'SELECT COUNT(DISTINCT h.id) AS count FROM order_payment_request p JOIN dandorak_order_header h ON h.id=p.order_id WHERE ' +
              pending +
              " AND DATE(COALESCE(p.requested_at,CONVERT_TZ(h.order_date,'+00:00','+09:00')))=?",
            [today],
            tx.sql
          );
          if (BigInt(String(rows[0]?.count ?? 0)) > 0n)
            tasks.push({
              key: code + ':' + today,
              target: null,
              reference: 'PAYMENT_REQUEST_DAILY',
              referenceId: null,
              orderId: null,
              variables: { count: String(rows[0]!.count) },
              payload: { date: today },
            });
        }
        if (job === 'JOB-005' || job === 'JOB-006') {
          const days =
            job === 'JOB-005'
              ? [tomorrow]
              : Array.from({ length: 6 }, (_, i) =>
                  local(new Date(now.getTime() + i * 86400000)).slice(0, 10)
                );
          for (const day of days) {
            for (const record of await this.targetData(r, day, tx.sql)) {
              const h = record.order,
                lines = record.items;
              const amount = lines.reduce(
                  (n, l) => n + BigInt(String(l.quantity)) * BigInt(String(l.unit_price)),
                  0n
                ),
                quantity = lines.reduce((n, l) => n + BigInt(String(l.quantity)), 0n);
              let stage = 'REMINDER',
                effective = today,
                penalty = '0';
              if (job === 'JOB-006') {
                let freeDays: number,
                  fullDays: number,
                  fullHour = 15;
                if (amount <= 1000000n) {
                  freeDays = 1;
                  fullDays = 0;
                  fullHour = 0;
                } else if (amount <= 5000000n) {
                  freeDays = 3;
                  fullDays = 1;
                } else if (amount <= 10000000n) {
                  freeDays = 5;
                  fullDays = 3;
                } else continue;
                const base = Date.parse(day + 'T00:00:00+09:00'),
                  free = base - freeDays * 86400000 + 15 * 3600000,
                  full = base - fullDays * 86400000 + fullHour * 3600000;
                if (now.getTime() < free) continue;
                stage = now.getTime() < full ? 'PENALTY_20' : 'PENALTY_100';
                effective = new Date(stage === 'PENALTY_20' ? free : full).toISOString();
                penalty =
                  stage === 'PENALTY_20' ? ((amount + 2n) / 5n).toString() : amount.toString();
              }
              tasks.push({
                key: code + ':' + h.id + ':' + stage + ':' + effective,
                target: String(h.phone),
                reference: 'ORDER',
                referenceId: String(h.id),
                orderId: String(h.id),
                variables: {
                  order_id: String(h.id),
                  arrival_at: String(h.order_date),
                  title: String(h.title ?? ''),
                  address: String(h.roadAddress ?? h.address ?? ''),
                  items: lines.map((l) => String(l.menu_name) + ' ' + l.quantity).join(', '),
                  order_summary: day + '-' + quantity + '개-' + amount + '원',
                  penalty_amount: penalty,
                  next_change_message: '',
                  count: '1',
                },
                payload: {
                  order_id: String(h.id),
                  penalty_stage: stage,
                  total_amount: amount.toString(),
                },
              });
            }
          }
        }
        let created = 0,
          existing = 0;
        for (const task of tasks) {
          const render = (template: unknown) =>
            String(template ?? '').replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_, key: string) => {
              if (!Object.hasOwn(task.variables, key)) throw new ConflictException();
              return task.variables[key]!;
            });
          const title = render(rule.title_template),
            body = render(rule.body_template),
            url = rule.target_url_template ? render(rule.target_url_template) : null;
          if (title.length > 255 || (url?.length ?? 0) > 500)
            throw new UnprocessableEntityException();
          const key = 'tenapi:v2:' + digest(task.key);
          const previous = await this.repo.rows(
            'SELECT id FROM push_jobs WHERE dedup_key=?',
            [key],
            tx.sql
          );
          if (previous.length) {
            existing++;
            continue;
          }
          await this.repo.insert(
            'push_jobs',
            {
              rule_id: String(rule.id),
              template_id: String(rule.template_id),
              target_type: expected,
              target_key: task.target,
              reference_type: task.reference,
              reference_id: task.referenceId,
              order_id: task.orderId,
              title,
              body,
              target_url: url,
              payload_json: JSON.stringify(task.payload),
              scheduled_at: kst.slice(0, 19).replace('T', ' '),
              status: 'READY',
              dedup_key: key,
            },
            tx.sql
          );
          created++;
        }
        return { created, existing, skipped: 0 };
      }
    );
  }
  async recache(r: RequestWithId, b: z.infer<typeof range>) {
    admin(r);
    return this.commands.execute(
      r,
      'JOB-008',
      'availability',
      b,
      async () => admin(r),
      async (tx) => {
        const slots: Array<{ date: string; bucket: 'lunch' | 'afternoon' }> = [];
        for (let day = Date.parse(b.startDate); day <= Date.parse(b.endDate); day += 86400000)
          for (const bucket of ['lunch', 'afternoon'] as const)
            slots.push({ date: new Date(day).toISOString().slice(0, 10), bucket });
        await this.availability.lockSlots(slots, tx.sql);
        let updated = 0;
        for (const slot of slots) {
          await this.availability.refresh(slot, tx.sql);
          updated++;
        }
        return { updated };
      }
    );
  }
  async claim(r: RequestWithId) {
    admin(r);
    const a = actor(r);
    return this.commands.execute(
      r,
      'JOB-007',
      'push/claim',
      {},
      async () => admin(r),
      async (tx) => {
        const now = local(this.clock.now()).slice(0, 19).replace('T', ' ');
        const jobs = await this.repo.rows(
          "SELECT * FROM push_jobs WHERE attempt_count<5 AND scheduled_at<=? AND (status IN ('READY','FAILED') OR (status='LOCKED' AND locked_at<DATE_SUB(?,INTERVAL 2 MINUTE))) ORDER BY scheduled_at,id LIMIT 1 FOR UPDATE SKIP LOCKED",
          [now, now],
          tx.sql
        );
        if (!jobs[0]) return { job: null };
        const job = jobs[0];
        const where =
          job.target_type === 'ADMIN'
            ? 's.admin_device_yn=1'
            : "s.admin_device_yn=0 AND REGEXP_REPLACE(s.user_key,'[^0-9]','')=REGEXP_REPLACE(?,'[^0-9]','')";
        if (!['ADMIN', 'CUSTOMER'].includes(String(job.target_type))) throw new ConflictException();
        const subscriptions = await this.repo.rows(
          'SELECT s.id,s.fcm_token FROM push_subscriptions s WHERE s.enabled_yn=1 AND ' +
            where +
            " AND NOT EXISTS(SELECT 1 FROM push_message_logs l WHERE l.push_job_id=? AND l.subscription_id=s.id AND l.status IN ('SENT','EXPIRED')) ORDER BY s.id LIMIT 501",
          [...(job.target_type === 'ADMIN' ? [] : [job.target_key]), job.id],
          tx.sql
        );
        if (subscriptions.length > 500) throw new UnprocessableEntityException();
        const ids = subscriptions.map((s) => String(s.id)).sort(),
          token = randomBytes(16).toString('hex') + '.' + digest(ids),
          owner = digest([a.service.id, a.user.subject, token]);
        await this.repo.update(
          'push_jobs',
          'id',
          String(job.id),
          {
            status: 'LOCKED',
            locked_at: now,
            worker_id: owner,
            attempt_count: Number(job.attempt_count) + 1,
          },
          tx.sql
        );
        return {
          job: {
            jobId: String(job.id),
            leaseToken: token,
            title: String(job.title),
            body: String(job.body),
            targetUrl: job.target_url ?? null,
            payloadJson: job.payload_json ?? null,
            recipients: subscriptions.map((s) => ({
              subscriptionId: String(s.id),
              fcmToken: String(s.fcm_token),
            })),
          },
        };
      }
    );
  }
  async ack(r: RequestWithId, b: z.infer<typeof ack>) {
    admin(r);
    const a = actor(r);
    return this.commands.execute(
      r,
      'JOB-007',
      'push/ack/' + b.jobId,
      b as JsonValue,
      async () => admin(r),
      async (tx) => {
        const row = await this.repo.one(
          'SELECT *,locked_at>=DATE_SUB(?,INTERVAL 2 MINUTE) AS valid FROM push_jobs WHERE id=? FOR UPDATE',
          [local(this.clock.now()).slice(0, 19).replace('T', ' '), b.jobId],
          tx.sql
        );
        const ids = b.results.map((x) => x.subscriptionId).sort();
        if (
          new Set(ids).size !== ids.length ||
          row.status !== 'LOCKED' ||
          !row.valid ||
          row.worker_id !== digest([a.service.id, a.user.subject, b.leaseToken]) ||
          b.leaseToken.split('.')[1] !== digest(ids)
        )
          throw new ConflictException();
        for (const result of b.results) {
          await this.repo.insert(
            'push_message_logs',
            {
              push_job_id: b.jobId,
              subscription_id: result.subscriptionId,
              status: result.status,
              http_status: result.httpStatus ?? null,
              fcm_error_code: result.errorCode ?? null,
              error_message: null,
              sent_at:
                result.status === 'SENT'
                  ? local(this.clock.now()).slice(0, 19).replace('T', ' ')
                  : null,
            },
            tx.sql
          );
          if (result.status === 'EXPIRED')
            await this.repo.update(
              'push_subscriptions',
              'id',
              result.subscriptionId,
              { enabled_yn: 0 },
              tx.sql
            );
        }
        const failed = b.results.some((x) => x.status === 'FAILED');
        await this.repo.update(
          'push_jobs',
          'id',
          b.jobId,
          {
            status: failed ? 'FAILED' : 'DONE',
            locked_at: null,
            worker_id: null,
            last_error: failed ? 'DELIVERY_FAILED' : null,
            ...(!failed
              ? { sent_at: local(this.clock.now()).slice(0, 19).replace('T', ' ') }
              : {
                  scheduled_at: local(
                    new Date(
                      this.clock.now().getTime() +
                        Math.min(3600000, 30000 * 2 ** Number(row.attempt_count))
                    )
                  )
                    .slice(0, 19)
                    .replace('T', ' '),
                }),
          },
          tx.sql
        );
        return { jobId: b.jobId, status: failed ? 'FAILED' : 'DONE' };
      }
    );
  }
}
@ApiTags('dandorak-internal-data-jobs')
@Controller('dandorak/internal/jobs')
export class DataJobsController {
  constructor(private readonly service: DataJobsService) {}
  @Get('monthly-status')
  @Contract('JOB-001', {
    admin: true,
    query: period,
    response: z.array(
      z
        .object({
          date: z.string(),
          orderCount: z.number(),
          itemQuantities: z.array(z.object({ itemId: z.string(), quantity: z.string() }).strict()),
          quoteTotal: z.string(),
          employees: z.array(
            z.object({ id: z.string(), name: z.string(), role: z.number() }).strict()
          ),
        })
        .strict()
    ),
  })
  monthly(@Req() r: RequestWithId, @Query() q: unknown) {
    return this.service.monthly(r, parse(period, q).startDate);
  }
  @Get('next-day-sms-targets')
  @Contract('JOB-002', { admin: true, query: empty, response: targets })
  sms(@Req() r: RequestWithId, @Query() q: unknown) {
    parse(empty, q);
    return this.service.nextDay(r);
  }
  @Post('payment-imminent')
  @Contract('JOB-003', { admin: true, body: empty, mutation: true, response: generation })
  imminent(@Req() r: RequestWithId, @Body() b: unknown) {
    parse(empty, b ?? {});
    return this.service.generate(r, 'JOB-003');
  }
  @Post('payment-daily')
  @Contract('JOB-004', { admin: true, body: empty, mutation: true, response: generation })
  daily(@Req() r: RequestWithId, @Body() b: unknown) {
    parse(empty, b ?? {});
    return this.service.generate(r, 'JOB-004');
  }
  @Post('tomorrow-reminders')
  @Contract('JOB-005', { admin: true, body: empty, mutation: true, response: generation })
  reminders(@Req() r: RequestWithId, @Body() b: unknown) {
    parse(empty, b ?? {});
    return this.service.generate(r, 'JOB-005');
  }
  @Post('penalty-notices')
  @Contract('JOB-006', { admin: true, body: empty, mutation: true, response: generation })
  penalties(@Req() r: RequestWithId, @Body() b: unknown) {
    parse(empty, b ?? {});
    return this.service.generate(r, 'JOB-006');
  }
  @Post('push/claim')
  @Contract('JOB-007', {
    operationSuffix: 'claim',
    admin: true,
    body: empty,
    mutation: true,
    response: mutationSchema(z.object({ job: claimed.nullable() }).strict()),
  })
  claim(@Req() r: RequestWithId, @Body() b: unknown) {
    parse(empty, b ?? {});
    return this.service.claim(r);
  }
  @Post('push/ack')
  @Contract('JOB-007', {
    operationSuffix: 'ack',
    admin: true,
    body: ack,
    mutation: true,
    response: mutationSchema(
      z.object({ jobId: z.string(), status: z.enum(['DONE', 'FAILED']) }).strict()
    ),
  })
  ack(@Req() r: RequestWithId, @Body() b: unknown) {
    return this.service.ack(r, parse(ack, b));
  }
  @Post('availability-recalculate')
  @Contract('JOB-008', {
    admin: true,
    body: range,
    mutation: true,
    response: mutationSchema(z.object({ updated: z.number() }).strict()),
  })
  recache(@Req() r: RequestWithId, @Body() b: unknown) {
    return this.service.recache(r, parse(range, b));
  }
}
