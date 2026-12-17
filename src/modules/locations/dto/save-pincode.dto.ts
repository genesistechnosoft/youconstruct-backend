import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNumber, IsUUID, Max, Min, ValidateIf } from 'class-validator';
import { INDIA_LATITUDE, INDIA_LONGITUDE } from '../locations.constants';

export class SavePincodeDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  cityId!: string;

  @ApiPropertyOptional({
    example: 30.7463,
    description:
      'Within India (6 to 37.5). Required with longitude for a new pincode; omit both to keep the current position.',
  })
  @ValidateIf((_, value) => value !== undefined)
  @IsNumber()
  @Min(INDIA_LATITUDE.min)
  @Max(INDIA_LATITUDE.max)
  latitude?: number;

  @ApiPropertyOptional({
    example: 76.6469,
    description: 'Within India (68 to 97.5). Always sent with latitude.',
  })
  @ValidateIf((_, value) => value !== undefined)
  @IsNumber()
  @Min(INDIA_LONGITUDE.min)
  @Max(INDIA_LONGITUDE.max)
  longitude?: number;
}
