import { Module } from '@nestjs/common';
import {
  AdminLocationsController,
  LocationsController,
} from './locations.controller';
import { LocationsRepository } from './locations.repository';
import { LocationsService } from './locations.service';

/**
 * States, cities and pincodes (with coordinates). The data comes from
 * prisma/data/india-pincodes.csv via `pnpm run sync:locations`.
 */
@Module({
  controllers: [LocationsController, AdminLocationsController],
  providers: [LocationsService, LocationsRepository],
  exports: [LocationsService],
})
export class LocationsModule {}
