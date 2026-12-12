import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsEnum, IsInt, IsOptional, IsUUID, Max, Min } from 'class-validator';
import { EnquiryStatus } from '../../../../generated/prisma/client.js';

export class CustomerEnquiryFiltersDto {
  @ApiPropertyOptional({ example: 1, default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = 1;

  @ApiPropertyOptional({ example: 20, default: 20, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 20;
}

export class EnquiryFiltersDto extends CustomerEnquiryFiltersDto {
  @ApiPropertyOptional({ enum: EnquiryStatus })
  @IsOptional()
  @IsEnum(EnquiryStatus)
  status?: EnquiryStatus;
}

export class AdminEnquiryFiltersDto extends EnquiryFiltersDto {
  @ApiPropertyOptional({ description: 'Only this professional' })
  @IsOptional()
  @IsUUID()
  professionalId?: string;
}
