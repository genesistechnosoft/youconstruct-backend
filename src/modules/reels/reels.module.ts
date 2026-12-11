import { Module } from '@nestjs/common';
import { PlatformSettingsModule } from '../platform-settings/platform-settings.module';
import { ProfessionalReelsController } from './controllers/professional-reels.controller';
import { VendorReelsController } from './controllers/vendor-reels.controller';
import { ReelFilesService } from './reel-files.service';
import { ReelLifecycleService } from './reel-lifecycle.service';
import { ReelUploadValidatorService } from './reel-upload-validator.service';
import { ReelsAuthorService } from './reels-author.service';
import { ReelsRepository } from './reels.repository';

@Module({
  imports: [PlatformSettingsModule],
  controllers: [VendorReelsController, ProfessionalReelsController],
  providers: [
    ReelsRepository,
    ReelFilesService,
    ReelLifecycleService,
    ReelUploadValidatorService,
    ReelsAuthorService,
  ],
  exports: [ReelLifecycleService, ReelFilesService, ReelsRepository],
})
export class ReelsModule {}
