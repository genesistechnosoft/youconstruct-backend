import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsDateString,
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';
import { VendorEnquiryStatus } from '../../../../generated/prisma/client.js';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';
import { VendorInboxStatus } from '../vendor-enquiries.constants';

export class CustomerVendorEnquiryFiltersDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: VendorEnquiryStatus })
  @IsOptional()
  @IsEnum(VendorEnquiryStatus)
  status?: VendorEnquiryStatus;
}

export class VendorInboxFiltersDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: VendorInboxStatus })
  @IsOptional()
  @IsEnum(VendorInboxStatus)
  status?: VendorInboxStatus;
}

export class VendorSummaryFiltersDto extends PaginationQueryDto {
  @ApiPropertyOptional({
    example: '2026-12-01T00:00:00+05:30',
    description: 'Enquiries created at or after this time',
  })
  @IsOptional()
  @IsDateString()
  from?: string;

  @ApiPropertyOptional({
    example: '2027-01-01T00:00:00+05:30',
    description: 'Enquiries created before this time',
  })
  @IsOptional()
  @IsDateString()
  to?: string;
}

export class AdminVendorEnquiryFiltersDto extends VendorSummaryFiltersDto {
  @ApiPropertyOptional({ enum: VendorEnquiryStatus })
  @IsOptional()
  @IsEnum(VendorEnquiryStatus)
  status?: VendorEnquiryStatus;

  @ApiPropertyOptional({ description: 'Enquiries sent to this vendor' })
  @IsOptional()
  @IsUUID()
  vendorId?: string;

  @ApiPropertyOptional({ description: 'Enquiries this vendor won' })
  @IsOptional()
  @IsUUID()
  selectedVendorId?: string;

  @ApiPropertyOptional({
    description: 'Matches customer name, phone or vendor name',
    maxLength: 100,
  })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MaxLength(100)
  search?: string;
}
