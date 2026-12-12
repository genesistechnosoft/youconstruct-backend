import { Module } from '@nestjs/common';
import { ProfessionalsModule } from '../professionals/professionals.module';
import {
  AdminEnquiriesController,
  CustomerEnquiriesController,
  ProfessionalEnquiriesController,
} from './enquiries.controller';
import { EnquiriesRepository } from './enquiries.repository';
import { EnquiriesService } from './enquiries.service';

@Module({
  imports: [ProfessionalsModule],
  controllers: [
    CustomerEnquiriesController,
    ProfessionalEnquiriesController,
    AdminEnquiriesController,
  ],
  providers: [EnquiriesService, EnquiriesRepository],
})
export class EnquiriesModule {}
