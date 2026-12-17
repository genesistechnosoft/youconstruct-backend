import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsLatitude,
  IsLongitude,
  IsNumber,
  IsOptional,
  Matches,
} from 'class-validator';

/**
 * The customer's location, used only to work out `vendor.distanceKm`.
 * Coordinates outside India are accepted so GPS never breaks the page.
 */
export class ProductDetailQueryDto {
  @ApiPropertyOptional({
    example: '143001',
    description: 'Used when latitude and longitude are not sent.',
  })
  @IsOptional()
  @Matches(/^[1-9]\d{5}$/, { message: 'pincode must be exactly 6 digits' })
  pincode?: string;

  @ApiPropertyOptional({
    example: 31.6386,
    description: 'From GPS or a saved address. Always sent with longitude.',
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @IsLatitude()
  latitude?: number;

  @ApiPropertyOptional({
    example: 74.8826,
    description: 'From GPS or a saved address. Always sent with latitude.',
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @IsLongitude()
  longitude?: number;
}
