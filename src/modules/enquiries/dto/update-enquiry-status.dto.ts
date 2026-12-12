import { ApiProperty } from '@nestjs/swagger';
import { IsIn } from 'class-validator';
import { EnquiryStatus } from '../../../../generated/prisma/client.js';

const TARGET_STATUSES = [EnquiryStatus.CONTACTED, EnquiryStatus.CLOSED];

export class UpdateEnquiryStatusDto {
  @ApiProperty({ enum: TARGET_STATUSES })
  @IsIn(TARGET_STATUSES)
  status!: typeof EnquiryStatus.CONTACTED | typeof EnquiryStatus.CLOSED;
}
