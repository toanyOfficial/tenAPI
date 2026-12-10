import {
  Body,
  Controller,
  Delete,
  Get,
  Injectable,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { RequestWithId } from '../../common/http';
import { JsonValue } from '../domain/idempotency';
import { Contract } from './contract';
import { BusinessCommands } from './commands';
import { BusinessRepository, project } from './repository';
import { admin, id, match, pageFields, parse, version, z } from './validation';
import { mutationSchema, pageSchema, viewSchema } from './views';
const vendorFields = [
  'vendor_id',
  'official_name',
  'business_no',
  'unique_no',
  'representative_name',
  'address',
  'primary_email',
  'phone',
  'channel_nickname',
  'memo',
] as const;
const aliasFields = [
  'keyword_id',
  'vendor_id',
  'keyword',
  'keyword_normalized',
  'keyword_type',
] as const;
const vendorView = viewSchema('vendor_master', vendorFields);
const aliasView = viewSchema('vendor_keyword', aliasFields);
const detailView = vendorView.extend({ aliases: z.array(aliasView), version: z.string() });
const update = z
  .object({
    phone: z.string().max(32).optional(),
    channelNickname: z.string().max(20).optional(),
    primaryEmail: z.email().max(255).nullable().optional(),
    memo: z.string().max(16000).nullable().optional(),
    address: z.string().max(500).nullable().optional(),
  })
  .strict();
const create = update.extend({
  officialName: z.string().min(1).max(255),
  phone: z.string().max(32),
  channelNickname: z.string().max(20),
  businessNo: z.string().max(20).nullable().optional(),
  uniqueNo: z.string().max(20).nullable().optional(),
  representativeName: z.string().max(255).nullable().optional(),
});
const aliasInput = z
  .object({ keyword: z.string().min(1).max(255), keywordType: z.string().min(1).max(30) })
  .strict();
const search = z.object({ keyword: z.string().max(255).default(''), ...pageFields }).strict();
const write = mutationSchema(z.object({ id: z.string(), version: z.string() }).strict());
function normalize(value: string) {
  return value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('ko-KR');
}
@Injectable()
export class VendorService {
  constructor(
    private readonly repo: BusinessRepository,
    private readonly commands: BusinessCommands
  ) {}
  async load(
    r: RequestWithId,
    key: string,
    session?: import('../../database/mysql').SqlSession,
    lock = false
  ) {
    admin(r);
    const row = await this.repo.one(
      'SELECT * FROM vendor_master WHERE vendor_id=?' + (lock ? ' FOR UPDATE' : ''),
      [key],
      session
    );
    const aliases = await this.repo.rows(
      'SELECT * FROM vendor_keyword WHERE vendor_id=? ORDER BY keyword_id',
      [key],
      session
    );
    return { row, aliases, version: version([row, aliases]) };
  }
  async detail(r: RequestWithId, key: string) {
    const value = await this.load(r, key);
    return {
      ...project(value.row, vendorFields),
      aliases: value.aliases.map((a) => project(a, aliasFields)),
      version: value.version,
    };
  }
  async search(r: RequestWithId, q: z.infer<typeof search>) {
    admin(r);
    const term = '%' + normalize(q.keyword) + '%';
    const from =
      ' FROM vendor_master v WHERE v.official_name LIKE ? OR v.phone LIKE ? OR EXISTS (SELECT 1 FROM vendor_keyword k WHERE k.vendor_id=v.vendor_id AND k.keyword_normalized LIKE ?)';
    const result = await this.repo.paged(
      'SELECT v.*' + from + ' ORDER BY v.vendor_id',
      'SELECT COUNT(*) AS total' + from,
      [term, term, term],
      q.page,
      q.pageSize
    );
    return { ...result, rows: result.rows.map((row) => project(row, vendorFields)) };
  }
  async create(r: RequestWithId, b: z.infer<typeof create>) {
    admin(r);
    return this.commands.execute(
      r,
      'DDK-126',
      'vendors',
      b as JsonValue,
      async () => admin(r),
      async (tx) => {
        const key = await this.repo.insert(
          'vendor_master',
          {
            official_name: b.officialName,
            phone: b.phone,
            channel_nickname: b.channelNickname,
            business_no: b.businessNo ?? null,
            business_no_digits: b.businessNo ? b.businessNo.replace(/\D/g, '') : null,
            unique_no: b.uniqueNo ?? null,
            unique_no_digits: b.uniqueNo ? b.uniqueNo.replace(/\D/g, '') : null,
            representative_name: b.representativeName ?? null,
            primary_email: b.primaryEmail ?? null,
            memo: b.memo ?? null,
            address: b.address ?? null,
          },
          tx.sql
        );
        await this.repo.insert(
          'vendor_keyword',
          {
            vendor_id: key,
            keyword: b.officialName,
            keyword_normalized: normalize(b.officialName),
            keyword_type: 'NAME',
          },
          tx.sql
        );
        return { id: key, version: (await this.load(r, key, tx.sql)).version };
      }
    );
  }
  async update(r: RequestWithId, key: string, b: z.infer<typeof update>) {
    admin(r);
    return this.commands.execute(
      r,
      'DDK-124',
      'vendors/' + key,
      b as JsonValue,
      async () => admin(r),
      async (tx) => {
        const before = await this.load(r, key, tx.sql, true);
        match(r, [before.row, before.aliases]);
        const fields: Record<string, string | null> = {};
        const map = {
          phone: 'phone',
          channelNickname: 'channel_nickname',
          primaryEmail: 'primary_email',
          memo: 'memo',
          address: 'address',
        } as const;
        for (const k of Object.keys(map) as Array<keyof typeof map>)
          if (b[k] !== undefined) fields[map[k]] = b[k]!;
        await this.repo.update('vendor_master', 'vendor_id', key, fields, tx.sql);
        return { id: key, version: (await this.load(r, key, tx.sql)).version };
      }
    );
  }
  async alias(
    r: RequestWithId,
    key: string,
    b: z.infer<typeof aliasInput> | { keywordId: string },
    remove: boolean
  ) {
    admin(r);
    return this.commands.execute(
      r,
      remove ? 'DDK-122' : 'DDK-121',
      'vendors/' + key,
      b,
      async () => admin(r),
      async (tx) => {
        const before = await this.load(r, key, tx.sql, true);
        match(r, [before.row, before.aliases]);
        if ('keywordId' in b) {
          await this.repo.one(
            'SELECT keyword_id FROM vendor_keyword WHERE keyword_id=? AND vendor_id=?',
            [b.keywordId, key],
            tx.sql
          );
          await this.repo.rows(
            'DELETE FROM vendor_keyword WHERE keyword_id=? AND vendor_id=?',
            [b.keywordId, key],
            tx.sql
          );
        } else
          await this.repo.insert(
            'vendor_keyword',
            {
              vendor_id: key,
              keyword: b.keyword,
              keyword_normalized: normalize(b.keyword),
              keyword_type: b.keywordType,
            },
            tx.sql
          );
        return { id: key, version: (await this.load(r, key, tx.sql)).version };
      }
    );
  }
}
@ApiTags('dandorak-vendors')
@Controller('dandorak/tax-invoice/entities')
export class VendorController {
  constructor(private readonly service: VendorService) {}
  @Get()
  @Contract('DDK-125', { admin: true, query: search, response: pageSchema(vendorView) })
  search(@Req() r: RequestWithId, @Query() q: unknown) {
    return this.service.search(r, parse(search, q));
  }
  @Post()
  @Contract('DDK-126', { admin: true, body: create, mutation: true, response: write })
  create(@Req() r: RequestWithId, @Body() b: unknown) {
    return this.service.create(r, parse(create, b));
  }
  @Get(':id')
  @Contract('DDK-123', { admin: true, response: detailView })
  detail(@Req() r: RequestWithId, @Param('id') key: unknown) {
    return this.service.detail(r, parse(id, key));
  }
  @Patch(':id')
  @Contract('DDK-124', {
    admin: true,
    body: update,
    mutation: true,
    versioned: true,
    response: write,
  })
  update(@Req() r: RequestWithId, @Param('id') key: unknown, @Body() b: unknown) {
    return this.service.update(r, parse(id, key), parse(update, b));
  }
  @Post(':id/alias')
  @Contract('DDK-121', {
    admin: true,
    body: aliasInput,
    mutation: true,
    versioned: true,
    response: write,
  })
  alias(@Req() r: RequestWithId, @Param('id') key: unknown, @Body() b: unknown) {
    return this.service.alias(r, parse(id, key), parse(aliasInput, b), false);
  }
  @Delete(':id/alias')
  @Contract('DDK-122', {
    admin: true,
    query: z.object({ keywordId: id }).strict(),
    mutation: true,
    versioned: true,
    response: write,
  })
  remove(@Req() r: RequestWithId, @Param('id') key: unknown, @Query() q: unknown) {
    return this.service.alias(
      r,
      parse(id, key),
      parse(z.object({ keywordId: id }).strict(), q),
      true
    );
  }
}
