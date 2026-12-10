import { Module } from '@nestjs/common';
import { ApiAuthentication } from './auth';
@Module({
  providers: [{ provide: ApiAuthentication, useFactory: () => new ApiAuthentication() }],
  exports: [ApiAuthentication],
})
export class AuthModule {}
