import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { ReelsMaintenanceProcessor } from '../../queue/processors/reels-maintenance.processor';
import { REELS_MAINTENANCE_QUEUE } from '../../queue/queue.constants';
import { MediaModule } from '../media/media.module';
import { PlatformSettingsModule } from '../platform-settings/platform-settings.module';
import { AdminReelsController } from './controllers/admin-reels.controller';
import { ProfessionalReelsController } from './controllers/professional-reels.controller';
import { PublicReelsController } from './controllers/public-reels.controller';
import { VendorReelsController } from './controllers/vendor-reels.controller';
import { ReelFilesService } from './reel-files.service';
import { ReelLifecycleService } from './reel-lifecycle.service';
import { ReelUploadValidatorService } from './reel-upload-validator.service';
import { ReelViewsService } from './reel-views.service';
import { ReelsModerationService } from './reels-moderation.service';
import { ReelsAuthorService } from './reels-author.service';
import { ReelsFeedService } from './reels-feed.service';
import { ReelsMaintenanceService } from './reels-maintenance.service';
import { ReelsRepository } from './reels.repository';

@Module({
  imports: [
    BullModule.registerQueue({ name: REELS_MAINTENANCE_QUEUE }),
    PlatformSettingsModule,
    MediaModule,
  ],
  controllers: [
    VendorReelsController,
    ProfessionalReelsController,
    AdminReelsController,
    PublicReelsController,
  ],
  providers: [
    ReelsRepository,
    ReelFilesService,
    ReelLifecycleService,
    ReelUploadValidatorService,
    ReelsAuthorService,
    ReelViewsService,
    ReelsModerationService,
    ReelsFeedService,
    ReelsMaintenanceService,
    ReelsMaintenanceProcessor,
  ],
  exports: [
    ReelLifecycleService,
    ReelFilesService,
    ReelsRepository,
    ReelsFeedService,
  ],
})
export class ReelsModule {}
