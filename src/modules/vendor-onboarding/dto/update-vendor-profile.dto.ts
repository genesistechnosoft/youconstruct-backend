import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { LocationFieldsDto } from '../../locations/dto/location-fields.dto';
import { GSTIN_PATTERN } from '../vendor-onboarding.constants.js';

export class UpdateVendorProfileDto extends LocationFieldsDto {
  @ApiPropertyOptional({ example: 'Lakshmi Tiles' })
  @IsOptional()
  @IsString()
  businessName?: string;

  @ApiPropertyOptional({ example: '12 Market Road' })
  @IsOptional()
  @IsString()
  businessAddress?: string;

  @ApiPropertyOptional({ example: '33ABCDE1234F1Z5' })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toUpperCase() : undefined,
  )
  @IsString()
  @Matches(GSTIN_PATTERN, {
    message: 'gstNumber must be a valid 15-character GSTIN',
  })
  gstNumber?: string;

  @ApiPropertyOptional({ example: 'Premium construction materials supplier.' })
  @IsOptional()
  @IsString()
  @MaxLength(280)
  bio?: string;

  @ApiPropertyOptional({
    example:
      'Family-run tile yard supplying contractors across Chennai since 1998.',
    maxLength: 2000,
    nullable: true,
  })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  about?: string | null;
}
