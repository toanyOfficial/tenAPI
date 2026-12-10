import {
  Body,
  Controller,
  Get,
  Injectable,
  NotFoundException,
  Post,
  Query,
  Req,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { RequestWithId } from '../../common/http';
import { Contract } from './contract';
import { BusinessRepository, project, json } from './repository';
import { actor, admin, id, money, owner, pageFields, parse, z } from './validation';
import { itemFields, itemView, pageSchema, viewSchema } from './views';
import { calculateStandardCharges } from '../domain/service-charges';
const empty = z.object({}).strict();
const search = z.object({ keyword: z.string().max(100).default(''), ...pageFields }).strict();
const categoryFields = ['id', 'name', 'remark', 'comparative_quote_name'] as const;
const categoryView = viewSchema('dandorak_category', categoryFields);
const checklistView = viewSchema('dandorak_checklist', ['id', 'name']);
const pricesView = z.object({ delivery: z.number().int(), pickup: z.number().int() }).strict();
const chargeBody = z
  .object({
    items: z
      .array(z.object({ itemId: id, quantity: z.number().int().min(1).max(32767) }).strict())
      .min(1)
      .max(100),
    deliveryFee: money,
    pickupRequired: z.boolean(),
    pickupFeeWaived: z.boolean().default(false),
    fulfillmentMethod: z.enum(['DELIVERY', 'STORE_PICKUP']).default('DELIVERY'),
  })
  .strict();
const chargeView = z
  .object({
    lines: z.array(
      z
        .object({
          itemId: z.enum(['119', '91']),
          quantity: z.string(),
          unitPrice: z.string(),
          amount: z.string(),
        })
        .strict()
    ),
    totalAmount: z.string(),
  })
  .strict();
@Injectable()
export class ReferenceService {
  constructor(private readonly repository: BusinessRepository) {}
  async items(request: RequestWithId, query: z.infer<typeof search>) {
    admin(request);
    const result = await this.repository.paged(
      'SELECT ' +
        itemFields.join(',') +
        ' FROM dandorak_item WHERE name LIKE ? OR long_name LIKE ? ORDER BY id',
      'SELECT COUNT(*) AS total FROM dandorak_item WHERE name LIKE ? OR long_name LIKE ?',
      ['%' + query.keyword + '%', '%' + query.keyword + '%'],
      query.page,
      query.pageSize
    );
    return { ...result, rows: result.rows.map((r) => project(r, itemFields)) };
  }
  async checklist() {
    return (await this.repository.rows('SELECT id,name FROM dandorak_checklist ORDER BY id')).map(
      (r) => project(r, ['id', 'name'])
    );
  }
  async publicMenu() {
    const categories = await this.repository.rows(
      'SELECT id,name,remark,comparative_quote_name FROM dandorak_category WHERE id BETWEEN 1 AND 9 ORDER BY id'
    );
    const rows = await this.repository.rows(
      'SELECT p.category_id,p.seq,i.id,i.name,i.long_name,i.main_dish,i.price,i.included_item_set,i.item_type FROM dandorak_item_position p JOIN dandorak_item i ON i.id=p.item_id WHERE p.category_id BETWEEN 1 AND 9 ORDER BY p.category_id,p.seq,p.id'
    );
    return categories.map((c) => ({
      ...project(c, categoryFields),
      items: rows.filter((i) => i.category_id === c.id).map((i) => project(i, itemFields)),
    }));
  }
  async prices() {
    const rows = await this.repository.rows(
      'SELECT id,price FROM dandorak_item WHERE id IN (?,?) ORDER BY id',
      [119, 91]
    );
    const delivery = rows.find((r) => r.id === 119);
    const pickup = rows.find((r) => r.id === 91);
    if (!delivery || !pickup || Number(delivery.price) <= 0 || Number(pickup.price) < 0)
      throw new UnprocessableEntityException();
    return { delivery: Number(delivery.price), pickup: Number(pickup.price) };
  }
  async charges(request: RequestWithId, body: z.infer<typeof chargeBody>) {
    actor(request);
    if (body.pickupFeeWaived) admin(request);
    const rows = await this.repository.rows(
      'SELECT id,item_type FROM dandorak_item WHERE id IN (' +
        body.items.map(() => '?').join(',') +
        ')',
      body.items.map((i) => i.itemId)
    );
    if (rows.length !== new Set(body.items.map((i) => i.itemId)).size)
      throw new NotFoundException();
    // STORE_PICKUP has no transport/collection services; pickupRequired is a contradictory input.

    const prices = await this.prices();
    return calculateStandardCharges({
      baseDeliveryFee: body.fulfillmentMethod === 'STORE_PICKUP' ? '0' : body.deliveryFee,
      deliveryUnitPrice: String(prices.delivery),
      pickupUnitPrice: String(prices.pickup),
      items: body.items.map((i) => ({
        type: rows.find((r) => String(r.id) === i.itemId)!.item_type,
        quantity: String(i.quantity),
      })),
      pickupRequired: body.pickupRequired,
      pickupFeeWaived: body.pickupFeeWaived,
    });
  }
  async survey(type: number) {
    const rows = await this.repository.rows(
      'SELECT q_id,q_ctxt,a_id,a_ctxt FROM marketing_master WHERE type=? ORDER BY q_id,id',
      [type]
    );
    const groups = new Map<
      string,
      { qId: string; qCtxt: string; answers: Array<{ aId: string; aCtxt: string }> }
    >();
    for (const row of rows) {
      const key = String(row.q_id);
      const group = groups.get(key) ?? { qId: key, qCtxt: String(row.q_ctxt), answers: [] };
      group.answers.push({ aId: String(row.a_id), aCtxt: String(row.a_ctxt) });
      groups.set(key, group);
    }
    return [...groups.values()];
  }
}
@ApiTags('dandorak-reference')
@Controller('dandorak')
export class ReferenceController {
  constructor(private readonly service: ReferenceService) {}
  @Get('dandorak-items')
  @Contract('DDK-011', { admin: true, query: search, response: pageSchema(itemView) })
  items(@Req() r: RequestWithId, @Query() q: unknown) {
    return this.service.items(r, parse(search, q));
  }
  @Get('orders/checklist')
  @Contract('DDK-058', { query: empty, response: z.array(checklistView) })
  checklist(@Query() q: unknown) {
    parse(empty, q);
    return this.service.checklist();
  }
  @Get('public/menu')
  @Contract('DDK-133', {
    query: empty,
    response: z.array(categoryView.extend({ items: z.array(itemView) })),
  })
  menu(@Query() q: unknown) {
    parse(empty, q);
    return this.service.publicMenu();
  }
  @Get('order-service-prices')
  @Contract('DDK-051', { query: empty, response: pricesView })
  prices(@Query() q: unknown) {
    parse(empty, q);
    return this.service.prices();
  }
  @Post('order-service-prices')
  @Contract('DDK-052', { body: chargeBody, response: chargeView })
  charges(@Req() r: RequestWithId, @Body() b: unknown) {
    return this.service.charges(r, parse(chargeBody, b));
  }
  @Get('customer/marketing-survey')
  @Contract('DDK-007', {
    query: z.object({ type: z.coerce.number().int().min(1).max(2) }).strict(),
    response: z.array(
      z
        .object({
          qId: z.string(),
          qCtxt: z.string(),
          answers: z.array(z.object({ aId: z.string(), aCtxt: z.string() }).strict()),
        })
        .strict()
    ),
  })
  survey(@Query() q: unknown) {
    return this.service.survey(
      parse(z.object({ type: z.coerce.number().int().min(1).max(2) }).strict(), q).type
    );
  }
}
