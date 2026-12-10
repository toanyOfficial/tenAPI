import { Controller, Get, Injectable, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { RequestWithId } from '../../common/http';
import { Contract } from './contract';
import { BusinessRepository } from './repository';
import { admin, parse, rangeQuery, z } from './validation';
import { pageSchema } from './views';
const itemType = z.enum(['PRODUCT', 'GOODS', 'SERVICE', 'OTHER']);
const query = rangeQuery.safeExtend({
  itemTypes: z
    .union([itemType, z.array(itemType).max(4)])
    .transform((v) => (Array.isArray(v) ? v : [v]))
    .optional(),
});
const row = z
  .object({
    period: z.string(),
    itemId: z.string().nullable(),
    categoryId: z.string().nullable(),
    itemType: z.string().nullable(),
    weekday: z.number().int().nullable(),
    quantity: z.string(),
    grossOrderAmount: z.string(),
  })
  .strict();
@Injectable()
export class StatisticsService {
  constructor(private readonly repo: BusinessRepository) {}
  async report(
    r: RequestWithId,
    q: z.infer<typeof query>,
    kind:
      | 'daily'
      | 'weekday-monthly'
      | 'daily-item'
      | 'daily-category'
      | 'monthly-item'
      | 'monthly-category'
  ) {
    admin(r);
    const category = kind.endsWith('category');
    const item = kind.endsWith('item');
    const month = kind.startsWith('monthly');
    const weekday = kind === 'weekday-monthly';
    const period = month
      ? "DATE_FORMAT(CONVERT_TZ(h.order_date,'+00:00','+09:00'),'%Y-%m')"
      : "DATE_FORMAT(CONVERT_TZ(h.order_date,'+00:00','+09:00'),'%Y-%m-%d')";
    const fields = [
      period + ' AS period',
      item ? 'CAST(d.item_id AS CHAR) AS itemId' : 'NULL AS itemId',
      category ? 'CAST(p.category_id AS CHAR) AS categoryId' : 'NULL AS categoryId',
      weekday ? "COALESCE(i.item_type,'OTHER') AS itemType" : 'NULL AS itemType',
      weekday
        ? "DAYOFWEEK(CONVERT_TZ(h.order_date,'+00:00','+09:00')) AS weekday"
        : 'NULL AS weekday',
      'CAST(COALESCE(SUM(d.quantity),0) AS CHAR) AS quantity',
      'CAST(COALESCE(SUM(d.quantity*d.unit_price),0) AS CHAR) AS grossOrderAmount',
    ];
    const group = [
      period,
      ...(item ? ['d.item_id'] : []),
      ...(category ? ['p.category_id'] : []),
      ...(weekday
        ? ["COALESCE(i.item_type,'OTHER')", "DAYOFWEEK(CONVERT_TZ(h.order_date,'+00:00','+09:00'))"]
        : []),
    ].join(',');
    const values: Array<string | number> = [q.startDate, q.endDate];
    let from =
      ' FROM dandorak_order_header h JOIN dandorak_order_detail d ON d.header_id=h.id LEFT JOIN dandorak_item i ON i.id=d.item_id' +
      (category
        ? ' LEFT JOIN (SELECT DISTINCT category_id,item_id FROM dandorak_item_position) p ON p.item_id=d.item_id'
        : '') +
      ' WHERE h.cancel_yn=0 AND h.order_date>=DATE_SUB(?,INTERVAL 9 HOUR) AND h.order_date<DATE_ADD(DATE_SUB(?,INTERVAL 9 HOUR),INTERVAL 1 DAY)';
    if (q.itemTypes?.length) {
      from +=
        " AND COALESCE(i.item_type,'OTHER') IN (" + q.itemTypes.map(() => '?').join(',') + ')';
      values.push(...q.itemTypes);
    }
    return this.repo.paged(
      'SELECT ' + fields.join(',') + from + ' GROUP BY ' + group + ' ORDER BY ' + group,
      'SELECT COUNT(*) AS total FROM (SELECT 1' + from + ' GROUP BY ' + group + ') grouped',
      values,
      q.page,
      q.pageSize
    );
  }
}
@ApiTags('dandorak-statistics')
@Controller('dandorak/settlement')
export class StatisticsController {
  constructor(private readonly service: StatisticsService) {}
  @Get('daily')
  @Contract('DDK-115', { admin: true, query, response: pageSchema(row) })
  daily(@Req() r: RequestWithId, @Query() q: unknown) {
    return this.service.report(r, parse(query, q), 'daily');
  }
  @Get('weekday-monthly')
  @Contract('DDK-116', { admin: true, query, response: pageSchema(row) })
  weekday(@Req() r: RequestWithId, @Query() q: unknown) {
    return this.service.report(r, parse(query, q), 'weekday-monthly');
  }
  @Get('daily-item')
  @Contract('DDK-117', { admin: true, query, response: pageSchema(row) })
  item(@Req() r: RequestWithId, @Query() q: unknown) {
    return this.service.report(r, parse(query, q), 'daily-item');
  }
  @Get('daily-category')
  @Contract('DDK-118', { admin: true, query, response: pageSchema(row) })
  category(@Req() r: RequestWithId, @Query() q: unknown) {
    return this.service.report(r, parse(query, q), 'daily-category');
  }
  @Get('monthly-item')
  @Contract('DDK-119', { admin: true, query, response: pageSchema(row) })
  monthItem(@Req() r: RequestWithId, @Query() q: unknown) {
    return this.service.report(r, parse(query, q), 'monthly-item');
  }
  @Get('monthly-category')
  @Contract('DDK-120', { admin: true, query, response: pageSchema(row) })
  monthCategory(@Req() r: RequestWithId, @Query() q: unknown) {
    return this.service.report(r, parse(query, q), 'monthly-category');
  }
}
