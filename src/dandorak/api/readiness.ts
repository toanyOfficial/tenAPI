import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { Contract } from './contract';
import { MysqlDatabase } from '../../database/mysql';
import { z } from './validation';
@Controller('api/v1/health')
export class DatabaseStatusController {
  constructor(private readonly db: MysqlDatabase) {}
  @Get('ready')
  @Contract('DDK-134', { response: z.object({ ready: z.boolean() }).strict() })
  async ready() {
    if (!(await this.db.check())) throw new ServiceUnavailableException();
    return { ready: true };
  }
}
