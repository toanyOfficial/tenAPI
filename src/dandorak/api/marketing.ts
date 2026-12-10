import { businessAccess } from './validation';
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
import { RequestWithId } from '../../common/http';
import { JsonValue, requestHash } from '../domain/idempotency';
import { Contract } from './contract';
import { BusinessCommands } from './commands';
import { BusinessRepository, project } from './repository';
import { admin, date, dateTime, id, pageFields, parse, sqlTime, version, z } from './validation';
import { mutationSchema, pageSchema, viewSchema } from './views';
const metric = z
  .object({
    source: z.enum(['place', 'booking', 'review', 'report', 'smartcall']),
    category: z.string().min(1).max(100),
    reportKey: z.string().max(150).default(''),
    metricCode: z.string().max(150),
    metricName: z.string().min(1).max(200),
    valueScope: z.enum(['daily', 'period_total', 'dimension']),
    metricDate: date.nullable(),
    segmentKey: z.string().max(200).default(''),
    dimensionName: z.string().max(150).default(''),
    dimensionValue: z.string().max(500).default(''),
    value: z.string().regex(/^-?\d{1,14}(\.\d{1,4})?$/),
    ranking: z.number().int().nullable().optional(),
    version: z.string().optional(),
  })
  .strict();
const dataset = z
  .object({
    businessId: id,
    periodType: z.enum(['daily', 'weekly', 'monthly', 'custom']),
    startDate: date,
    endDate: date,
    metrics: z.array(metric).min(1).max(100),
  })
  .strict()
  .refine((v) => v.endDate >= v.startDate);
const capture = z
  .object({
    captureId: z.string().min(1).max(80),
    source: z.string().min(1).max(50),
    targetType: z.enum(['report', 'place', 'smartcall']),
    extensionVersion: z.string().max(50),
    capturedAt: dateTime,
    placeId: z.string().min(1).max(50),
    bookingBusinessId: z.string().max(50),
    requestUrl: z.string().max(1000),
    requestMethod: z.enum(['GET', 'POST']),
    responseStatus: z.number().int().min(100).max(599),
    responseBodyJson: z
      .string()
      .max(80000)
      .refine((v) => {
        try {
          JSON.parse(v);
          return true;
        } catch {
          return false;
        }
      }),
    dataset,
  })
  .strict();
const monthly = z
  .object({ businessId: id, month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/), ...pageFields })
  .strict();
const valueFields = [
  'id',
  'period_id',
  'metric_id',
  'value_scope',
  'metric_date',
  'segment_key',
  'dimension_name',
  'dimension_value',
  'metric_value',
  'ranking',
] as const;
const valueView = viewSchema('sp_metric_value', valueFields).extend({
  metric_name: z.string(),
  metric_code: z.string(),
  version: z.string(),
});
function nonIdentifying(value: unknown): void {
  const pending: Array<[unknown, number]> = [[value, 0]];
  let nodes = 0;
  while (pending.length) {
    const [v, depth] = pending.pop()!;
    if (depth > 32 || ++nodes > 20000) throw new UnprocessableEntityException();
    if (v && typeof v === 'object')
      for (const [key, item] of Object.entries(v)) {
        if (
          /^(password|authorization|cookie|token|accesstoken|refreshtoken|fcmToken|cardnumber|email|phone)$/i.test(
            key.replace(/_/g, '')
          )
        )
          throw new UnprocessableEntityException();
        pending.push([item, depth + 1]);
      }
  }
}
@Injectable()
export class MarketingService {
  constructor(
    private readonly repo: BusinessRepository,
    private readonly commands: BusinessCommands
  ) {}
  async writeDataset(
    r: RequestWithId,
    b: z.infer<typeof dataset>,
    session: import('../../database/mysql').SqlSession
  ) {
    await this.repo.one(
      'SELECT id FROM sp_business WHERE id=? FOR UPDATE',
      [b.businessId],
      session
    );
    await this.repo.rows(
      'INSERT INTO sp_period (business_id,period_type,start_date,end_date) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE id=LAST_INSERT_ID(id)',
      [b.businessId, b.periodType, b.startDate, b.endDate],
      session
    );
    const period = await this.repo.one(
      'SELECT id FROM sp_period WHERE business_id=? AND period_type=? AND start_date=? AND end_date=? FOR UPDATE',
      [b.businessId, b.periodType, b.startDate, b.endDate],
      session
    );
    const ids: string[] = [];
    for (const m of b.metrics) {
      if (m.metricDate && (m.metricDate < b.startDate || m.metricDate > b.endDate))
        throw new UnprocessableEntityException();
      const known = await this.repo.rows(
        'SELECT * FROM sp_metric WHERE source=? AND category=? AND report_key=? AND metric_code=?',
        [m.source, m.category, m.reportKey, m.metricCode],
        session
      );
      let metricId: string;
      if (known[0]) {
        if (known[0].metric_name !== m.metricName) throw new ConflictException();
        metricId = String(known[0].id);
      } else
        metricId = await this.repo.insert(
          'sp_metric',
          {
            source: m.source,
            category: m.category,
            report_key: m.reportKey,
            metric_code: m.metricCode,
            metric_name: m.metricName,
          },
          session
        );
      const existing = await this.repo.rows(
        "SELECT * FROM sp_metric_value WHERE period_id=? AND metric_id=? AND value_scope=? AND metric_date_key=COALESCE(?,'1000-01-01') AND segment_key=? AND dimension_name=? AND dimension_value=? FOR UPDATE",
        [
          period.id,
          metricId,
          m.valueScope,
          m.metricDate,
          m.segmentKey,
          m.dimensionName,
          m.dimensionValue,
        ],
        session
      );
      let key: string;
      const values = {
        period_id: period.id,
        metric_id: metricId,
        value_scope: m.valueScope,
        metric_date: m.metricDate,
        segment_key: m.segmentKey,
        dimension_name: m.dimensionName,
        dimension_value: m.dimensionValue,
        metric_value: m.value,
        ranking: m.ranking ?? null,
      };
      if (existing[0]) {
        if (m.version !== version(existing[0])) throw new ConflictException();
        key = String(existing[0].id);
        await this.repo.update('sp_metric_value', 'id', key, values, session);
      } else key = await this.repo.insert('sp_metric_value', values, session);
      ids.push(key);
    }
    return { periodId: String(period.id), valueIds: ids };
  }
  async dataset(r: RequestWithId, b: z.infer<typeof dataset>) {
    admin(r);
    businessAccess(r, b.businessId);
    return this.commands.execute(
      r,
      'DDK-035',
      'metrics/' + b.businessId,
      b as JsonValue,
      async () => admin(r),
      (tx) => this.writeDataset(r, b, tx.sql)
    );
  }
  async capture(r: RequestWithId, b: z.infer<typeof capture>) {
    admin(r);
    businessAccess(r, b.dataset.businessId);
    nonIdentifying(JSON.parse(b.responseBodyJson));
    return this.commands.execute(
      r,
      'DDK-033',
      'captures/' + b.captureId,
      b as JsonValue,
      async () => admin(r),
      async (tx): Promise<JsonValue> => {
        const business = await this.repo.one(
          'SELECT * FROM sp_business WHERE id=? FOR UPDATE',
          [b.dataset.businessId],
          tx.sql
        );
        if (
          String(business.place_id) !== b.placeId ||
          (business.booking_business_id !== null &&
            String(business.booking_business_id) !== b.bookingBusinessId)
        )
          throw new UnprocessableEntityException();
        const hash = requestHash(b as JsonValue);
        const previous = await this.repo.rows(
          'SELECT id,payload_hash FROM sp_extension_raw_import WHERE capture_id=?',
          [b.captureId],
          tx.sql
        );
        if (previous[0]) {
          if (previous[0].payload_hash !== hash) throw new ConflictException();
          return { captureId: String(previous[0].id), created: false };
        }
        const normalized = await this.writeDataset(r, b.dataset, tx.sql);
        const key = await this.repo.insert(
          'sp_extension_raw_import',
          {
            capture_id: b.captureId,
            source: b.source,
            target_type: b.targetType,
            extension_version: b.extensionVersion,
            captured_at: sqlTime(b.capturedAt),
            place_id: b.placeId,
            booking_business_id: b.bookingBusinessId,
            start_date: b.dataset.startDate,
            end_date: b.dataset.endDate,
            request_url: b.requestUrl,
            request_method: b.requestMethod,
            response_status: b.responseStatus,
            response_body_json: b.responseBodyJson,
            payload_hash: hash,
            parse_status: 'parsed',
          },
          tx.sql
        );
        return { captureId: key, created: true, ...normalized };
      }
    );
  }
  async monthly(r: RequestWithId, q: z.infer<typeof monthly>) {
    businessAccess(r, q.businessId);
    admin(r);
    const from =
      ' FROM sp_metric_value v JOIN sp_metric m ON m.id=v.metric_id JOIN sp_period p ON p.id=v.period_id WHERE p.business_id=? AND p.start_date<DATE_ADD(?,INTERVAL 1 MONTH) AND p.end_date>=?';
    const args = [q.businessId, q.month + '-01', q.month + '-01'];
    const page = await this.repo.paged(
      'SELECT v.*,m.metric_name,m.metric_code' + from + ' ORDER BY p.start_date,v.metric_date,v.id',
      'SELECT COUNT(*) AS total' + from,
      args,
      q.page,
      q.pageSize
    );
    return {
      ...page,
      rows: page.rows.map((x) => ({
        ...project(x, valueFields),
        metric_name: x.metric_name,
        metric_code: x.metric_code,
        version: version(
          Object.fromEntries(
            Object.entries(x).filter(([k]) => k !== 'metric_name' && k !== 'metric_code')
          )
        ),
      })),
    };
  }
}
@ApiTags('dandorak-marketing-data')
@Controller('dandorak/marketing-analysis')
export class MarketingController {
  constructor(private readonly service: MarketingService) {}
  @Post('extension/import')
  @Contract('DDK-033', {
    admin: true,
    body: capture,
    mutation: true,
    response: mutationSchema(
      z
        .object({
          captureId: z.string(),
          created: z.boolean(),
          periodId: z.string().optional(),
          valueIds: z.array(z.string()).optional(),
        })
        .strict()
    ),
  })
  capture(@Req() r: RequestWithId, @Body() b: unknown) {
    return this.service.capture(r, parse(capture, b));
  }
  @Post('naver/import')
  @Contract('DDK-035', {
    admin: true,
    body: dataset,
    mutation: true,
    response: mutationSchema(
      z.object({ periodId: z.string(), valueIds: z.array(z.string()) }).strict()
    ),
  })
  dataset(@Req() r: RequestWithId, @Body() b: unknown) {
    return this.service.dataset(r, parse(dataset, b));
  }
  @Get('monthly')
  @Contract('DDK-034', { admin: true, query: monthly, response: pageSchema(valueView) })
  monthly(@Req() r: RequestWithId, @Query() q: unknown) {
    return this.service.monthly(r, parse(monthly, q));
  }
}
