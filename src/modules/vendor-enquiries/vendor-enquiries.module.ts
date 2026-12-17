import { Module } from '@nestjs/common';
import { LocationsModule } from '../locations/locations.module';
import { MediaModule } from '../media/media.module';
import {
  AdminVendorEnquiriesController,
  CustomerVendorEnquiriesController,
  VendorEnquiriesController,
} from './vendor-enquiries.controller';
import { VendorEnquiriesRepository } from './vendor-enquiries.repository';
import { VendorEnquiriesService } from './vendor-enquiries.service';

/** Customer enquiries to the vendors they pick. Professional enquiries are in `enquiries`. */
@Module({
  imports: [LocationsModule, MediaModule],
  controllers: [
    CustomerVendorEnquiriesController,
    VendorEnquiriesController,
    AdminVendorEnquiriesController,
  ],
  providers: [VendorEnquiriesService, VendorEnquiriesRepository],
})
export class VendorEnquiriesModule {}
