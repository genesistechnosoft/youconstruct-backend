import { Module } from '@nestjs/common';
import { PlatformSettingsModule } from '../platform-settings/platform-settings.module';
import { AdminReelsController } from './controllers/admin-reels.controller';
import { ProfessionalReelsController } from './controllers/professional-reels.controller';
import { VendorReelsController } from './controllers/vendor-reels.controller';
import { ReelFilesService } from './reel-files.service';
import { ReelLifecycleService } from './reel-lifecycle.service';
import { ReelUploadValidatorService } from './reel-upload-validator.service';
import { ReelViewsService } from './reel-views.service';
import { ReelsModerationService } from './reels-moderation.service';
import { ReelsAuthorService } from './reels-author.service';
import { ReelsRepository } from './reels.repository';

@Module({
  imports: [PlatformSettingsModule],
  controllers: [
    VendorReelsController,
    ProfessionalReelsController,
    AdminReelsController,
  ],
  providers: [
    ReelsRepository,
    ReelFilesService,
    ReelLifecycleService,
    ReelUploadValidatorService,
    ReelsAuthorService,
    ReelViewsService,
    ReelsModerationService,
  ],
  exports: [ReelLifecycleService, ReelFilesService, ReelsRepository],
})
export class ReelsModule {}
