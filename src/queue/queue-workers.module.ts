import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { BulkUploadModule } from '../modules/bulk-upload/bulk-upload.module';
import { MediaModule } from '../modules/media/media.module';
import { OrdersModule } from '../modules/orders/orders.module';
import { ProfessionalProjectsModule } from '../modules/professional-projects/professional-projects.module';
import { ReelsModule } from '../modules/reels/reels.module';
import { BulkUploadProcessor } from './processors/bulk-upload.processor';
import { MediaProcessingProcessor } from './processors/media-processing.processor';
import { PaymentTimeoutProcessor } from './processors/payment-timeout.processor';
import { PurgeProjectMediaProcessor } from './processors/purge-project-media.processor';
import { ReelsMaintenanceProcessor } from './processors/reels-maintenance.processor';
import {
  BULK_PRODUCT_UPLOAD_QUEUE,
  MEDIA_PROCESSING_QUEUE,
  PAYMENT_TIMEOUT_QUEUE,
  PURGE_PROJECT_MEDIA_QUEUE,
  REELS_MAINTENANCE_QUEUE,
} from './queue.constants';

/**
 * Every BullMQ processor (job consumer) lives here, so job processing can run
 * in its own process. Feature modules only register queues and add jobs.
 *
 * Loaded by AppModule only when QUEUE_WORKERS_ENABLED is not "false":
 *  - `node dist/src/start.js` (production) runs the API with it off and a
 *    separate worker process (`dist/src/worker.js`) with it on;
 *  - `pnpm run start:dev` leaves it on, so local dev stays a single process.
 *
 * New processor: add it to `providers` below (not to its feature module) and
 * import the module that exports the services it needs.
 */
@Module({
  imports: [
    BullModule.registerQueue(
      { name: MEDIA_PROCESSING_QUEUE },
      { name: PAYMENT_TIMEOUT_QUEUE },
      { name: BULK_PRODUCT_UPLOAD_QUEUE },
      { name: PURGE_PROJECT_MEDIA_QUEUE },
      { name: REELS_MAINTENANCE_QUEUE },
    ),
    MediaModule,
    BulkUploadModule,
    OrdersModule,
    ProfessionalProjectsModule,
    ReelsModule,
  ],
  providers: [
    MediaProcessingProcessor,
    PaymentTimeoutProcessor,
    BulkUploadProcessor,
    PurgeProjectMediaProcessor,
    ReelsMaintenanceProcessor,
  ],
})
export class QueueWorkersModule {}
