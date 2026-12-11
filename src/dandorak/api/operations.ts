import { writeCaller } from '../../internal/request-context';
import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Injectable,
  NotFoundException,
  Param,
  Post,
  Req,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { RequestWithId } from '../../common/http';
import {
  MysqlCommandStore,
  operationOwner,
  operationStorageKey,
} from '../../database/mysql-command-store';
import { canonicalJson } from '../domain/idempotency';
import { Contract, implementedContracts } from './contract';
import { BusinessRepository } from './repository';
import { actor, owner, parse, z } from './validation';
const operationId = z.string().regex(/^p2[a-f0-9]{62}$/);
const state = z
  .object({
    requestId: z.string(),
    state: z.enum(['UNKNOWN', 'EXECUTING', 'FAILED', 'ABORTED', 'COMMITTED']),
    committed: z.boolean(),
    safeRetryWithOriginalKeyAndPayload: z.boolean(),
    result: z.json().optional(),
  })
  .strict();
const abort = z
  .object({ action: z.string().regex(/^(DDK|JOB)-\d{3}$/), resource: z.string().min(1).max(255) })
  .strict();
@Injectable()
export class OperationService {
  private readonly store: MysqlCommandStore;
  constructor(private readonly repo: BusinessRepository) {
    this.store = new MysqlCommandStore(repo.db);
  }
  access(r: RequestWithId, action: string) {
    const a = actor(r),
      contract = implementedContracts.get(action);
    if (
      !contract?.mutation ||
      (contract.admin && a.role !== 'ADMIN')
    )
      throw new ForbiddenException();
  }
  async read(r: RequestWithId, id: string, resolve = false) {
    const a = writeCaller(r);
    const record = await this.store.lookup(id, operationOwner(a.clientId, a.actorId));
    if (!record) {
      if (!resolve) throw new NotFoundException();
      return {
        requestId: id,
        state: 'UNKNOWN',
        committed: false,
        safeRetryWithOriginalKeyAndPayload: true,
      };
    }
    this.access(r, record.action);
    if (record.orderId) owner(r, (await this.repo.header(record.orderId)).phone);
    return {
      requestId: id,
      state: record.state,
      committed: record.committed,
      safeRetryWithOriginalKeyAndPayload: ['FAILED', 'EXECUTING'].includes(record.state),
      ...(record.result !== undefined ? { result: record.result } : {}),
    };
  }
  async abort(r: RequestWithId, id: string, b: z.infer<typeof abort>) {
    this.access(r, b.action);
    const a = writeCaller(r),
      key = r.headers['idempotency-key'];
    if (typeof key !== 'string' || !key) throw new BadRequestException();
    const scope = canonicalJson([a.clientId, a.actorId, b.action, b.resource]);
    if (operationStorageKey(scope, key) !== id) throw new ForbiddenException();
    const orderId = /^orders\/(\d+)$/.exec(b.resource)?.[1];
    if (orderId) owner(r, (await this.repo.header(orderId)).phone);
    await this.store.abort(scope, key);
    return {
      requestId: id,
      state: 'ABORTED',
      committed: false,
      safeRetryWithOriginalKeyAndPayload: false,
    };
  }
}
@ApiTags('dandorak-operations')
@Controller('dandorak/operations')
export class OperationController {
  constructor(private readonly service: OperationService) {}
  @Get(':requestId')
  @Contract('DDK-128', { clientRequired:true,response: state })
  read(@Req() r: RequestWithId, @Param('requestId') key: unknown) {
    return this.service.read(r, parse(operationId, key));
  }
  @Post(':requestId/resolve')
  @Contract('DDK-129', { clientRequired:true,body: z.object({}).strict(), response: state })
  resolve(@Req() r: RequestWithId, @Param('requestId') key: unknown, @Body() body: unknown) {
    parse(z.object({}).strict(), body ?? {});
    return this.service.read(r, parse(operationId, key), true);
  }
  @Post(':requestId/abort')
  @Contract('DDK-130', { body: abort, mutation: true, response: state })
  abort(@Req() r: RequestWithId, @Param('requestId') key: unknown, @Body() body: unknown) {
    return this.service.abort(r, parse(operationId, key), parse(abort, body));
  }
}
