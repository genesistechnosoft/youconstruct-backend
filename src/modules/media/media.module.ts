import { BullModule } from '@nestjs/bullmq';
import { Module, forwardRef } from '@nestjs/common';
import {
  DEFAULT_QUEUE_JOB_OPTIONS,
  MEDIA_PROCESSING_QUEUE,
} from '../../queue/queue.constants';
import { VendorStoreModule } from '../vendor-store/vendor-store.module';
import { VendorMediaController } from './media.controller';
import { MediaRepository } from './media.repository';
import { MediaService } from './media.service';

@Module({
  imports: [
    BullModule.registerQueue({
      name: MEDIA_PROCESSING_QUEUE,
      defaultJobOptions: DEFAULT_QUEUE_JOB_OPTIONS,
    }),
    forwardRef(() => VendorStoreModule),
  ],
  controllers: [VendorMediaController],
  providers: [MediaService, MediaRepository],
  exports: [MediaService, MediaRepository],
})
export class MediaModule {}
