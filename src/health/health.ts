import { Controller, Get, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ApiOkResponse, ApiServiceUnavailableResponse, ApiTags } from '@nestjs/swagger';
import { DatabaseReadiness, databaseBudgets } from '../database/database';
import { Public } from '../auth/auth';
import { HealthResponseDto, ErrorResponseDto } from '../common/dto';
@Injectable()
export class ReadinessService {
  private stopping = false;
  constructor(private readonly database: DatabaseReadiness) {}
  beginShutdown(): void { this.stopping = true; }
  async check(): Promise<boolean> {
    if (this.stopping) return false;
    let timer: NodeJS.Timeout | undefined;
    try {
      return await Promise.race([this.database.check(), new Promise<false>(resolve => {
        timer = setTimeout(() => resolve(false), databaseBudgets.readinessTimeoutMs);
      })]) && !this.stopping;
    } catch { return false; }
    finally { clearTimeout(timer); }
  }
}
@ApiTags('health')
@Controller()
export class HealthController {
  constructor(private readonly readiness: ReadinessService) {}
  @Public() @Get('health/live') @ApiOkResponse({ type: HealthResponseDto })
  live(): HealthResponseDto { return { status: 'ok' }; }
  @Public() @Get('health/ready') @ApiOkResponse({ type: HealthResponseDto })
  @ApiServiceUnavailableResponse({ type: ErrorResponseDto })
  async ready(): Promise<HealthResponseDto> {
    if (!await this.readiness.check()) throw new ServiceUnavailableException();
    return { status: 'ok' };
  }
  @Public() @Get() @ApiOkResponse({ type: HealthResponseDto })
  @ApiServiceUnavailableResponse({ type: ErrorResponseDto })
  root(): Promise<HealthResponseDto> { return this.ready(); }
}
