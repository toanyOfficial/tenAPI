import { BadRequestException, Injectable } from '@nestjs/common';
import { RequestWithId } from '../../common/http';
import {
  MysqlCommandStore,
  MysqlCommandTransaction,
  operationStorageKey,
} from '../../database/mysql-command-store';
import { canonicalJson, IdempotentCommands, JsonValue } from '../domain/idempotency';
import { BusinessRepository } from './repository';
import { actor } from './validation';
@Injectable()
export class BusinessCommands {
  private readonly commands: IdempotentCommands<MysqlCommandTransaction>;
  constructor(private readonly repository: BusinessRepository) {
    this.commands = new IdempotentCommands(new MysqlCommandStore(repository.db));
  }
  async execute(
    request: RequestWithId,
    action: string,
    resource: string,
    input: JsonValue,
    authorize: () => Promise<void>,
    work: (tx: MysqlCommandTransaction) => Promise<JsonValue>
  ): Promise<JsonValue> {
    const principal = actor(request);
    const key = request.headers['idempotency-key'];
    if (typeof key !== 'string' || !key.length) throw new BadRequestException();
    const result = await this.commands.execute({
      identity: {
        serviceId: principal.service.id,
        subject: principal.user.subject,
        action,
        resourceKey: resource,
      },
      key,
      input: { data: input, version: String(request.headers['if-match'] ?? '') },
      authorize,
      work,
    });
    return {
      result: result.result,
      replayed: result.replayed,
      operationId: operationStorageKey(
        canonicalJson([principal.service.id, principal.user.subject, action, resource]),
        key
      ),
    };
  }
}
