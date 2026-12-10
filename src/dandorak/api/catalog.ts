import {
  Body,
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
import { Contract } from './contract';
import { CatalogRepository, phoneDigits, idSet } from './catalog.repository';
import { AvailabilityRepository } from './availability.repository';
import { actor, admin, date, id, owner, parse, z } from './validation';
import { itemView, itemFields } from './views';
import { project } from './repository';
const phone = z.string().min(1).max(32);
const context = z.object({ phone: phone.optional() }).strict();
const positioned = z
  .object({
    itemId: z.string(),
    categoryId: z.number(),
    categoryName: z.string(),
    name: z.string(),
    longName: z.string(),
    price: z.number(),
    itemType: z.string(),
    seq: z.number().nullable(),
    includedItemSetJson: z.string().nullable(),
  })
  .strict();
const category = z.object({ id: z.number(), name: z.string() }).strict();
const availabilityQuery = z
  .object({
    date,
    time: z.string().regex(/^(1[0-8]):[0-5]\d$/),
    province: z.string().min(1).max(50),
    district: z.string().min(1).max(50),
  })
  .strict();
const availabilityView = z
  .object({
    date: z.string(),
    bucket: z.enum(['lunch', 'afternoon']),
    orderCount: z.number(),
    orderAmount: z.string(),
    totalQuantity: z.string(),
    isManual: z.boolean(),
    status: z.enum(['smooth', 'busy', 'closed']),
    deliveryFee: z.string(),
    baseMinimumOrderAmount: z.string(),
    minimumOrderAmount: z.string().nullable(),
  })
  .strict();
@Injectable()
export class CatalogService {
  constructor(
    readonly catalog: CatalogRepository,
    readonly availability: AvailabilityRepository
  ) {}
  resolvePhone(r: RequestWithId, value?: string) {
    const a = actor(r);
    const phone = value ?? a.user.phone;
    if (!phone) throw new UnprocessableEntityException();
    owner(r, phone);
    return phone;
  }
  async layout(
    r: RequestWithId,
    value?: string,
    session?: import('../../database/mysql').SqlSession
  ) {
    const phone = this.resolvePhone(r, value);
    return this.catalog.layout(phone, session);
  }
  async products(r: RequestWithId, value?: string, administratorCatalog = false) {
    if (administratorCatalog) admin(r);
    const rows = (
      administratorCatalog ? await this.catalog.layout(undefined) : await this.layout(r, value)
    ).filter((x) => x.item_type === 'PRODUCT');
    return rows.map((x) => ({
      itemId: String(x.itemId),
      categoryId: Number(x.categoryId),
      categoryName: String(x.categoryName),
      name: String(x.aliasName ?? x.name),
      longName: String(x.long_name),
      price: Number(x.price),
      itemType: String(x.item_type),
      seq: Number(x.seq),
      includedItemSetJson: x.included_item_set as string | null,
    }));
  }
  async categories(r: RequestWithId, value?: string) {
    return (await this.catalog.categories(this.resolvePhone(r, value))).map((x) => ({
      id: Number(x.id),
      name: String(x.name),
    }));
  }
  async keymap(r: RequestWithId, value: { categoryId: string; phone?: string }) {
    const allowed = await this.categories(r, value.phone);
    if (!allowed.some((c) => String(c.id) === value.categoryId)) return [];
    const rows = (await this.layout(r, value.phone)).filter(
      (x) => String(x.categoryId) === value.categoryId
    );
    const result = rows.map((x) => ({
      itemId: String(x.itemId),
      categoryId: Number(x.categoryId),
      categoryName: String(x.categoryName),
      name: String(x.aliasName ?? x.name),
      longName: String(x.long_name),
      price: Number(x.price),
      itemType: String(x.item_type),
      seq: Number(x.seq) as number | null,
      includedItemSetJson: x.included_item_set as string | null,
    }));
    if (value.categoryId === '10' && !result.some((x) => x.itemId === '91')) {
      const item = (await this.catalog.items(['91']))[0];
      if (item)
        result.push({
          itemId: '91',
          categoryId: 10,
          categoryName: String(allowed.find((c) => c.id === 10)!.name),
          name: String(item.name),
          longName: String(item.long_name),
          price: Number(item.price),
          itemType: String(item.item_type),
          seq: null,
          includedItemSetJson: item.included_item_set as string | null,
        });
    }
    return result;
  }
  async address(value: { province: string; district: string }) {
    const p = await this.catalog.district(value.province, value.district);
    return {
      province: value.province,
      district: value.district,
      deliveryFee: String(p.delivery_fee),
      minimumOrderAmount: String(p.minimum_order_amount),
    };
  }
  async goods() {
    return {
      goods: (await this.catalog.goods()).map((row) => project(row, itemFields)),
      includedItemSets: (await this.catalog.included()).map((row) => ({
        itemId: String(row.id),
        includedItemSetJson: String(row.included_item_set),
      })),
    };
  }
  async verified(r: RequestWithId, b: { ids: string[]; phone?: string }) {
    const rows = await this.layout(r, b.phone);
    const allowed = new Set(rows.map((x) => String(x.itemId)));
    if (b.ids.some((key) => !allowed.has(key))) throw new UnprocessableEntityException();
    return (await this.catalog.items(b.ids)).map((row) => project(row, itemFields));
  }
  async availabilityResult(
    q: z.infer<typeof availabilityQuery>,
    session?: import('../../database/mysql').SqlSession
  ) {
    const bucket = Number(q.time.slice(0, 2)) < 15 ? 'lunch' : 'afternoon';
    const result = await this.availability.read(q.date, bucket, session);
    const policy = await this.catalog.district(q.province, q.district, session);
    const minimum = BigInt(String(policy.minimum_order_amount));
    const adjusted =
      result.status === 'busy'
        ? ((minimum * 15n + 9999n) / 10000n) * 1000n
        : ((minimum + 999n) / 1000n) * 1000n;
    return {
      ...result,
      deliveryFee: String(policy.delivery_fee),
      baseMinimumOrderAmount: minimum.toString(),
      minimumOrderAmount: result.status === 'closed' ? null : adjusted.toString(),
    };
  }
}
@ApiTags('dandorak-catalog-policy')
@Controller('dandorak')
export class CatalogController {
  constructor(private readonly service: CatalogService) {}
  @Get('customer/product-menus')
  @Contract('DDK-010', { query: context, response: z.array(positioned) })
  products(@Req() r: RequestWithId, @Query() q: unknown) {
    return this.service.products(r, parse(context, q).phone);
  }
  @Get('customer/goods-menus')
  @Contract('DDK-006', {
    query: z.object({}).strict(),
    response: z
      .object({
        goods: z.array(itemView),
        includedItemSets: z.array(
          z.object({ itemId: z.string(), includedItemSetJson: z.string() }).strict()
        ),
      })
      .strict(),
  })
  goods(@Query() q: unknown) {
    parse(z.object({}).strict(), q);
    return this.service.goods();
  }
  @Get('orders/categories')
  @Contract('DDK-057', { query: context, response: z.array(category) })
  categories(@Req() r: RequestWithId, @Query() q: unknown) {
    return this.service.categories(r, parse(context, q).phone);
  }
  @Get('orders/keymap')
  @Contract('DDK-059', { query: context.extend({ categoryId: id }), response: z.array(positioned) })
  keymap(@Req() r: RequestWithId, @Query() q: unknown) {
    return this.service.keymap(r, parse(context.extend({ categoryId: id }), q));
  }
  @Get('order/menu-candidates')
  @Contract('DDK-054', {
    query: context.extend({ q: z.string().max(100).default('') }),
    response: z.array(positioned),
  })
  candidates(@Req() r: RequestWithId, @Query() q: unknown) {
    const p = parse(context.extend({ q: z.string().max(100).default('') }), q);
    return this.service
      .products(r, p.phone)
      .then((rows) => rows.filter((x) => (x.name + ' ' + x.longName).includes(p.q)));
  }
  @Post('order/verified-items')
  @Contract('DDK-055', {
    body: context.extend({ ids: z.array(id).min(1).max(100) }),
    response: z.array(itemView),
  })
  verified(@Req() r: RequestWithId, @Body() b: unknown) {
    return this.service.verified(r, parse(context.extend({ ids: z.array(id).min(1).max(100) }), b));
  }
  @Get('customer/order-availability')
  @Contract('DDK-008', { query: availabilityQuery, response: availabilityView })
  availability(@Query() q: unknown) {
    return this.service.availabilityResult(parse(availabilityQuery, q));
  }
  @Post('order/address-resolve')
  @Contract('DDK-053', {
    body: z
      .object({ province: z.string().min(1).max(50), district: z.string().min(1).max(50) })
      .strict(),
    response: z
      .object({
        province: z.string(),
        district: z.string(),
        deliveryFee: z.string(),
        minimumOrderAmount: z.string(),
      })
      .strict(),
  })
  address(@Body() b: unknown) {
    const value = parse(
      z
        .object({ province: z.string().min(1).max(50), district: z.string().min(1).max(50) })
        .strict(),
      b
    );
    return this.service.address(value);
  }
}
