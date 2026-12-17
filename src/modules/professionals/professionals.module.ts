import { Module } from '@nestjs/common';
import { LocationsModule } from '../locations/locations.module';
import { MediaModule } from '../media/media.module';
import { PlatformSettingsModule } from '../platform-settings/platform-settings.module';
import {
  AdminProfessionalsController,
  ProfessionalOnboardingController,
  ProfessionalRolesController,
  ProfessionalTeamController,
} from './professionals.controller';
import { ProfessionalsRepository } from './professionals.repository';
import { ProfessionalsService } from './professionals.service';

@Module({
  imports: [MediaModule, PlatformSettingsModule, LocationsModule],
  controllers: [
    ProfessionalOnboardingController,
    ProfessionalTeamController,
    ProfessionalRolesController,
    AdminProfessionalsController,
  ],
  providers: [ProfessionalsService, ProfessionalsRepository],
  exports: [ProfessionalsService, ProfessionalsRepository],
})
export class ProfessionalsModule {}
