import { DataJobsService, DataJobsController, JobClock } from './api/jobs';
import { UploadService, UploadController } from './api/upload';
import { TaxExportService, TaxExportController } from './api/tax-export';
import { DatabaseStatusController } from './api/readiness';
import { DocumentService, DocumentController } from './api/documents';
import { MappingRepository } from './api/mapping.repository';
import { MappingService, MappingController } from './api/mapping';
import { OperationService, OperationController } from './api/operations';
import { CatalogRepository } from './api/catalog.repository';
import { AvailabilityRepository } from './api/availability.repository';
import { CatalogService, CatalogController } from './api/catalog';
import { OrderWorkflowService, OrderWorkflowController } from './api/order-workflow';
import { MarketingService, MarketingController } from './api/marketing';
import { PushService, PushController } from './api/push';
import { StatisticsService, StatisticsController } from './api/statistics';
import { ClientService, ClientController } from './api/clients';
import { BusinessRepository } from './api/repository';
import { BusinessCommands } from './api/commands';
import { ScheduleService, ScheduleController } from './api/schedule';
import { VendorService, VendorController } from './api/vendors';
import { LedgerService, LedgerController } from './api/ledger';
import { PaymentService, PaymentController } from './api/payments';
import { QuoteService, QuoteController } from './api/quotes';
import { OrderService, OrderController } from './api/orders';
import { ReferenceService, ReferenceController } from './api/reference';
import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module';
import { DandorakReadController } from './read/read.controller';
import { DandorakReadRepository } from './read/read.repository';
import { DandorakReadService } from './read/read.service';
@Module({
  imports: [DatabaseModule],
  controllers: [
    DataJobsController,
    UploadController,
    TaxExportController,
    DatabaseStatusController,
    DocumentController,
    MappingController,
    OperationController,
    DandorakReadController,
    ReferenceController,
    QuoteController,
    PaymentController,
    LedgerController,
    VendorController,
    ScheduleController,
    StatisticsController,
    ClientController,
    MarketingController,
    PushController,
    CatalogController,
    OrderWorkflowController,
    OrderController,
  ],
  providers: [
    JobClock,
    DataJobsService,
    UploadService,
    TaxExportService,
    DocumentService,
    MappingRepository,
    MappingService,
    OperationService,
    DandorakReadRepository,
    DandorakReadService,
    BusinessRepository,
    BusinessCommands,
    ReferenceService,
    OrderService,
    QuoteService,
    PaymentService,
    LedgerService,
    VendorService,
    ScheduleService,
    StatisticsService,
    ClientService,
    MarketingService,
    PushService,
    CatalogRepository,
    AvailabilityRepository,
    CatalogService,
    OrderWorkflowService,
  ],
})
export class DandorakModule {}
