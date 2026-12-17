import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsNumber,
  IsOptional,
  IsUUID,
  Matches,
  Max,
  Min,
} from 'class-validator';
import { INDIA_LATITUDE, INDIA_LONGITUDE } from '../locations.constants';

/**
 * Location input shared by customer addresses, vendors and professionals.
 * LocationsService.resolveLocation() applies the rules across the fields.
 */
export class LocationFieldsDto {
  @ApiPropertyOptional({
    format: 'uuid',
    description:
      'City id from GET /locations/states/:stateId/cities or GET /locations/pincodes/:pincode. Must be in the same state as the pincode.',
  })
  @IsOptional()
  @IsUUID()
  cityId?: string;

  @ApiPropertyOptional({
    example: '143001',
    description: 'Must exist in GET /locations/pincodes/:pincode.',
  })
  @IsOptional()
  @Matches(/^[1-9]\d{5}$/, { message: 'pincode must be exactly 6 digits' })
  pincode?: string;

  @ApiPropertyOptional({
    example: 31.6386,
    minimum: INDIA_LATITUDE.min,
    maximum: INDIA_LATITUDE.max,
    description: 'From GPS or a map pin. Always sent with longitude.',
  })
  @IsOptional()
  @IsNumber()
  @Min(INDIA_LATITUDE.min)
  @Max(INDIA_LATITUDE.max)
  latitude?: number;

  @ApiPropertyOptional({
    example: 74.8826,
    minimum: INDIA_LONGITUDE.min,
    maximum: INDIA_LONGITUDE.max,
    description: 'From GPS or a map pin. Always sent with latitude.',
  })
  @IsOptional()
  @IsNumber()
  @Min(INDIA_LONGITUDE.min)
  @Max(INDIA_LONGITUDE.max)
  longitude?: number;
}
