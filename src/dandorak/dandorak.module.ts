import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module';
import { DandorakReadController } from './read/read.controller';
import { DandorakReadRepository } from './read/read.repository';
import { DandorakReadService } from './read/read.service';
@Module({ imports: [DatabaseModule], controllers: [DandorakReadController], providers: [DandorakReadRepository, DandorakReadService] })
export class DandorakModule {}
