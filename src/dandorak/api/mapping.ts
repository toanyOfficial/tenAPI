import {
  Body,
  Controller,
  Get,
  Injectable,
  Post,
  Query,
  Req,
  ConflictException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { RequestWithId } from '../../common/http';
import { SqlSession } from '../../database/mysql';
import { JsonValue } from '../domain/idempotency';
import { BusinessCommands } from './commands';
import { Contract } from './contract';
import {
  MappingRepository,
  Source,
  SourceRef,
  sourceRef,
  sourceQuery,
  sourceView,
  publicSource,
  refKey,
} from './mapping.repository';
import { admin, id, parse, version, z } from './validation';
import { mutationSchema, pageSchema } from './views';
const selections = z
  .object({
    groupId: id.nullable().default(null),
    left: z.array(sourceRef).max(100),
    right: z.array(sourceRef).max(100),
  })
  .strict()
  .refine((x) => x.left.length + x.right.length > 0);
const previewView = z
  .object({
    groupId: z.string().nullable(),
    sources: z.array(sourceView),
    leftTotal: z.string(),
    rightTotal: z.string(),
    difference: z.string(),
    previewKey: z.string(),
    canComplete: z.boolean(),
  })
  .strict();
// Extend before refining, so every accepted field is explicit.
const write = z
  .object({
    groupId: id.nullable().default(null),
    left: z.array(sourceRef).max(100),
    right: z.array(sourceRef).max(100),
    previewKey: z.string().length(64),
    memo: z.string().max(255).optional(),
  })
  .strict()
  .refine((x) => x.left.length + x.right.length > 0);
const result = mutationSchema(
  z.object({ groupId: z.string(), mapCount: z.number(), remainId: z.string().nullable() }).strict()
);
const automatic = z
  .object({
    from: sourceQuery.shape.from,
    to: sourceQuery.shape.to,
    stage: z.enum(['card', 'tax']).default('card'),
  })
  .strict()
  .refine((x) => x.to >= x.from && Date.parse(x.to) - Date.parse(x.from) <= 92 * 86400000);
const autoView = z
  .object({
    candidates: z.array(
      z
        .object({
          candidateId: z.string(),
          previewKey: z.string(),
          left: z.array(sourceRef),
          right: z.array(sourceRef),
          amount: z.string(),
        })
        .strict()
    ),
  })
  .strict();
const autoApply = automatic.extend({
  candidateIds: z.array(z.string().length(64)).min(1).max(100),
  previewKeys: z.array(z.string().length(64)).min(1).max(100),
});
const step2 = z
  .object({
    selectedQuotes: z.array(sourceRef).min(1).max(100),
    selectedPayments: z.array(sourceRef).min(1).max(100),
  })
  .strict();
const step2Apply = step2.extend({ previewKey: z.string().length(64) });
@Injectable()
export class MappingService {
  constructor(
    private readonly mapping: MappingRepository,
    private readonly commands: BusinessCommands
  ) {}
  async snapshot(b: z.infer<typeof selections>, sql?: SqlSession) {
    const sources = await this.mapping.sources([...b.left, ...b.right], sql),
      leftIds = new Set(b.left.map(refKey));
    if (sources.some((s) => (s.side === 'LEFT') !== leftIds.has(refKey(s))))
      throw new UnprocessableEntityException();
    const previous = b.groupId ? await this.mapping.group(b.groupId, sql) : [];
    if (b.groupId && !previous.length) throw new ConflictException();
    for (const source of sources) {
      if (source.groupId !== null && source.groupId !== b.groupId) throw new ConflictException();
      if (
        source.type === 'remain'
          ? source.status === 'complete'
          : source.status.startsWith('complete')
      )
        throw new ConflictException();
    }
    const left = sources
        .filter((s) => s.side === 'LEFT')
        .reduce((n, s) => n + BigInt(s.amount), 0n),
      right = sources.filter((s) => s.side === 'RIGHT').reduce((n, s) => n + BigInt(s.amount), 0n);
    const difference = left - right;
    return {
      sources,
      previous,
      left,
      right,
      difference,
      previewKey: version([b.groupId, sources.map(publicSource), previous]),
    };
  }
  async preview(r: RequestWithId, b: z.infer<typeof selections>) {
    admin(r);
    const p = await this.snapshot(b);
    return {
      groupId: b.groupId,
      sources: p.sources.map(publicSource),
      leftTotal: p.left.toString(),
      rightTotal: p.right.toString(),
      difference: p.difference.toString(),
      previewKey: p.previewKey,
      canComplete: p.left > 0n && p.right > 0n,
    };
  }
  async persist(b: z.infer<typeof write>, mode: 'temporary' | 'manual' | 'auto', sql: SqlSession) {
    const p = await this.snapshot(b, sql);
    if (p.previewKey !== b.previewKey) throw new ConflictException();
    if (
      mode !== 'temporary' &&
      (p.sources.every((s) => s.type === 'remain') || p.left === 0n || p.right === 0n)
    )
      throw new UnprocessableEntityException();
    if (mode === 'auto' && (p.difference !== 0n || p.sources.some((s) => s.type === 'remain')))
      throw new UnprocessableEntityException();
    const group = b.groupId ?? (await this.mapping.nextGroup(sql));
    let remainId: string | null = null;
    // Removing members is permitted only while the whole group is uncompleted.
    if (b.groupId) {
      const previousSources = await this.mapping.sources(this.mapping.refs(p.previous), sql);
      if (
        previousSources.some((s) =>
          s.type === 'remain' ? s.status === 'complete' : s.status.startsWith('complete')
        )
      )
        throw new ConflictException();
      await this.mapping.repo.rows(
        'DELETE FROM dandorak_payment_order_map WHERE group_id=?',
        [group],
        sql
      );
      for (const old of previousSources)
        if (!p.sources.some((s) => refKey(s) === refKey(old)))
          await this.mapping.status(old, old.type === 'remain' ? 'uncomplete' : 'initial', sql);
    }
    const abs = p.difference < 0n ? -p.difference : p.difference;
    if (mode === 'manual' && abs > 10n) {
      const side = p.difference > 0n ? 'LEFT' : 'RIGHT';
      const origins = p.sources
        .filter((s) => s.side === side && s.type !== 'remain')
        .sort(
          (a, b) => (b.date ?? '').localeCompare(a.date ?? '') || refKey(a).localeCompare(refKey(b))
        );
      const origin = origins[0];
      if (!origin || BigInt(origin.id) > 2147483647n || abs > 9999999999999n)
        throw new UnprocessableEntityException();
      remainId = await this.mapping.repo.insert(
        'settle_remained',
        {
          source_table: origin.type,
          source_id: origin.id,
          amount: abs.toString(),
          status: 'uncomplete',
          memo: b.memo ?? null,
        },
        sql
      );
    }
    for (const s of p.sources) {
      await this.mapping.addMap(group, s, sql);
      await this.mapping.status(
        s,
        s.type === 'remain'
          ? mode === 'temporary'
            ? 'uncomplete'
            : 'complete'
          : mode === 'temporary'
            ? 'partially_complete'
            : mode === 'auto'
              ? 'complete_auto'
              : 'complete_manual',
        sql
      );
    }
    return { groupId: group, mapCount: p.sources.length, remainId };
  }
  async save(
    r: RequestWithId,
    action: string,
    b: z.infer<typeof write>,
    mode: 'temporary' | 'manual' | 'auto'
  ) {
    admin(r);
    return this.commands.execute(
      r,
      action,
      'mapping/' + (b.groupId ?? 'new'),
      b as JsonValue,
      async () => admin(r),
      async (tx) => {
        await this.mapping.lock(tx.sql);
        return this.persist(b, mode, tx.sql);
      }
    );
  }
  async sources(r: RequestWithId, q: z.infer<typeof sourceQuery>, remains: boolean) {
    admin(r);
    return this.mapping.search(q, remains);
  }
  async group(r: RequestWithId, ref: SourceRef) {
    admin(r);
    const s = await this.mapping.source(ref);
    if (!s.groupId) return { groupId: null, sources: [publicSource(s)] };
    const sources = await this.mapping.sources(
      this.mapping.refs(await this.mapping.group(s.groupId))
    );
    return { groupId: s.groupId, sources: sources.map(publicSource) };
  }
  async force(r: RequestWithId, b: { remainId: string; memo: string; version: string }) {
    admin(r);
    return this.commands.execute(
      r,
      'DDK-077',
      'remain/' + b.remainId,
      b,
      async () => admin(r),
      async (tx) => {
        await this.mapping.lock(tx.sql);
        const s = await this.mapping.source({ type: 'remain', id: b.remainId }, tx.sql);
        if (s.version !== b.version || s.status !== 'uncomplete' || s.groupId !== null)
          throw new ConflictException();
        await this.mapping.repo.update(
          'settle_remained',
          'id',
          b.remainId,
          { status: 'complete', memo: b.memo },
          tx.sql
        );
        return { id: b.remainId };
      }
    );
  }
  async list(r: RequestWithId, q: z.infer<typeof sourceQuery>) {
    admin(r);
    const result = await this.mapping.mappingPage(q);
    const rows = [];
    for (const row of result.rows) {
      const source = await this.mapping.source(this.mapping.refs([row])[0]!, undefined, true);
      rows.push({ ...publicSource(source), groupId: String(row.group_id) });
    }
    return { ...result, rows };
  }
  async candidates(b: z.infer<typeof automatic>, sql?: SqlSession) {
    const buckets = new Map<string, { left: Source[]; right: Source[] }>();
    const tables = [
      { type: 'quote' as const, table: 'dandorak_quote_header', date: 'created_at' },
      {
        type: b.stage,
        table: b.stage === 'card' ? 'card_approval_details' : 'tax_invoice_sales',
        date: b.stage === 'card' ? 'transaction_date' : 'write_date',
      },
    ];
    for (const t of tables) {
      const ids = await this.mapping.searchIds(t.type, b.from, b.to, true, sql);
      if (ids.length > 1000) throw new UnprocessableEntityException();
      for (const row of ids) {
        let source: Source;
        try {
          source = await this.mapping.source({ type: t.type, id: String(row.id) }, sql);
        } catch (e) {
          if (e instanceof ConflictException || e instanceof UnprocessableEntityException) continue;
          throw e;
        }
        if (source.groupId) continue;
        const key =
          (source.date ?? '').slice(0, 10) + ':' + ((BigInt(source.amount) + 5n) / 10n).toString();
        const bucket = buckets.get(key) ?? { left: [], right: [] };
        bucket[source.side === 'LEFT' ? 'left' : 'right'].push(source);
        buckets.set(key, bucket);
      }
    }
    const candidates = [];
    for (const [key, bucket] of buckets) {
      if (!bucket.left.length || bucket.left.length !== bucket.right.length) continue;
      const left = bucket.left.reduce((n, s) => n + BigInt(s.amount), 0n),
        right = bucket.right.reduce((n, s) => n + BigInt(s.amount), 0n);
      if (left !== right) continue;
      const p = await this.snapshot(
        {
          groupId: null,
          left: bucket.left.map((s) => ({ type: s.type, id: s.id })),
          right: bucket.right.map((s) => ({ type: s.type, id: s.id })),
        },
        sql
      );
      candidates.push({
        candidateId: version([b.stage, key]),
        previewKey: p.previewKey,
        left: bucket.left.map((s) => ({ type: s.type, id: s.id })),
        right: bucket.right.map((s) => ({ type: s.type, id: s.id })),
        amount: left.toString(),
      });
    }
    return { candidates };
  }
  async autoApply(r: RequestWithId, b: z.infer<typeof autoApply>) {
    admin(r);
    if (
      b.candidateIds.length !== b.previewKeys.length ||
      new Set(b.candidateIds).size !== b.candidateIds.length
    )
      throw new UnprocessableEntityException();
    return this.commands.execute(
      r,
      'DDK-066',
      'mapping/auto',
      b as JsonValue,
      async () => admin(r),
      async (tx) => {
        await this.mapping.lock(tx.sql);
        const current = await this.candidates(b, tx.sql),
          groups: string[] = [];
        for (let i = 0; i < b.candidateIds.length; i++) {
          const candidate = current.candidates.find((c) => c.candidateId === b.candidateIds[i]);
          if (!candidate || candidate.previewKey !== b.previewKeys[i])
            throw new ConflictException();
          groups.push(
            (await this.persist({ ...candidate, groupId: null }, 'auto', tx.sql)).groupId
          );
        }
        return { groupIds: groups };
      }
    );
  }
}
@ApiTags('dandorak-payment-mapping')
@Controller('dandorak/payment-management')
export class MappingController {
  constructor(private readonly service: MappingService) {}
  @Get()
  @Contract('DDK-080', {
    admin: true,
    query: sourceQuery,
    response: pageSchema(sourceView.extend({ groupId: z.string() })),
  })
  list(@Req() r: RequestWithId, @Query() q: unknown) {
    return this.service.list(r, parse(sourceQuery, q));
  }
  @Get('manual-mapping/sources')
  @Contract('DDK-074', { admin: true, query: sourceQuery, response: pageSchema(sourceView) })
  sources(@Req() r: RequestWithId, @Query() q: unknown) {
    return this.service.sources(r, parse(sourceQuery, q), false);
  }
  @Get('remain-mapping/sources')
  @Contract('DDK-079', { admin: true, query: sourceQuery, response: pageSchema(sourceView) })
  remains(@Req() r: RequestWithId, @Query() q: unknown) {
    return this.service.sources(r, parse(sourceQuery, q), true);
  }
  @Post('manual-mapping/group-load')
  @Contract('DDK-073', {
    admin: true,
    body: sourceRef,
    response: z.object({ groupId: z.string().nullable(), sources: z.array(sourceView) }).strict(),
  })
  group(@Req() r: RequestWithId, @Body() b: unknown) {
    return this.service.group(r, parse(sourceRef, b));
  }
  @Post('remain-mapping/preview')
  @Contract('DDK-078', { admin: true, body: selections, response: previewView })
  preview(@Req() r: RequestWithId, @Body() b: unknown) {
    return this.service.preview(r, parse(selections, b));
  }
  @Post('manual-mapping/apply-temporary')
  @Contract('DDK-070', { admin: true, body: write, mutation: true, response: result })
  temporary(@Req() r: RequestWithId, @Body() b: unknown) {
    return this.service.save(r, 'DDK-070', parse(write, b), 'temporary');
  }
  @Post('manual-mapping/apply')
  @Contract('DDK-071', { admin: true, body: write, mutation: true, response: result })
  manual(@Req() r: RequestWithId, @Body() b: unknown) {
    return this.service.save(r, 'DDK-071', parse(write, b), 'manual');
  }
  @Post('manual-mapping/complete')
  @Contract('DDK-072', { admin: true, body: write, mutation: true, response: result })
  complete(@Req() r: RequestWithId, @Body() b: unknown) {
    return this.service.save(r, 'DDK-072', parse(write, b), 'manual');
  }
  @Post('remain-mapping/apply/temporary')
  @Contract('DDK-075', { admin: true, body: write, mutation: true, response: result })
  remainTemporary(@Req() r: RequestWithId, @Body() b: unknown) {
    return this.service.save(r, 'DDK-075', parse(write, b), 'temporary');
  }
  @Post('remain-mapping/apply/complete')
  @Contract('DDK-076', { admin: true, body: write, mutation: true, response: result })
  remainComplete(@Req() r: RequestWithId, @Body() b: unknown) {
    return this.service.save(r, 'DDK-076', parse(write, b), 'manual');
  }
  @Post('remain-mapping/force-complete')
  @Contract('DDK-077', {
    admin: true,
    body: z
      .object({ remainId: id, memo: z.string().trim().min(1).max(255), version: z.string() })
      .strict(),
    mutation: true,
    response: mutationSchema(z.object({ id: z.string() }).strict()),
  })
  force(@Req() r: RequestWithId, @Body() b: unknown) {
    return this.service.force(
      r,
      parse(
        z
          .object({ remainId: id, memo: z.string().trim().min(1).max(255), version: z.string() })
          .strict(),
        b
      )
    );
  }
  @Post('auto-mapping/preview/step1')
  @Contract('DDK-068', { admin: true, body: automatic, response: autoView })
  autoPreview(@Req() r: RequestWithId, @Body() b: unknown) {
    admin(r);
    return this.service.candidates(parse(automatic, b));
  }
  @Post('auto-mapping/apply/step1')
  @Contract('DDK-066', {
    admin: true,
    body: autoApply,
    mutation: true,
    response: mutationSchema(z.object({ groupIds: z.array(z.string()) }).strict()),
  })
  autoApply(@Req() r: RequestWithId, @Body() b: unknown) {
    return this.service.autoApply(r, parse(autoApply, b));
  }
  @Post('auto-mapping/preview/step2')
  @Contract('DDK-069', { admin: true, body: step2, response: previewView })
  step2Preview(@Req() r: RequestWithId, @Body() b: unknown) {
    const p = parse(step2, b);
    return this.service.preview(r, {
      groupId: null,
      left: p.selectedQuotes,
      right: p.selectedPayments,
    });
  }
  @Post('auto-mapping/apply/step2')
  @Contract('DDK-067', { admin: true, body: step2Apply, mutation: true, response: result })
  step2Apply(@Req() r: RequestWithId, @Body() b: unknown) {
    const p = parse(step2Apply, b);
    return this.service.save(
      r,
      'DDK-067',
      {
        groupId: null,
        left: p.selectedQuotes,
        right: p.selectedPayments,
        previewKey: p.previewKey,
      },
      'auto'
    );
  }
}
