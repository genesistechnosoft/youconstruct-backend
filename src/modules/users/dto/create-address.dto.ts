import { ApiProperty, ApiPropertyOptional, PickType } from '@nestjs/swagger';
import {
  IsBoolean,
  IsNotEmpty,
  IsOptional,
  IsPhoneNumber,
  IsString,
  IsUUID,
  Matches,
} from 'class-validator';
import { LocationFieldsDto } from '../../locations/dto/location-fields.dto';

export class CreateAddressDto extends PickType(LocationFieldsDto, [
  'latitude',
  'longitude',
] as const) {
  @ApiPropertyOptional({ example: 'Home' })
  @IsOptional()
  @IsString()
  label?: string;

  @ApiProperty({ example: '123 Main Street' })
  @IsString()
  @IsNotEmpty()
  line1: string;

  @ApiPropertyOptional({ example: 'Apt 4B' })
  @IsOptional()
  @IsString()
  line2?: string;

  @ApiProperty({
    format: 'uuid',
    description:
      'City id from GET /locations/states/:stateId/cities or GET /locations/pincodes/:pincode. Must be in the same state as the pincode.',
  })
  @IsUUID()
  cityId: string;

  @ApiProperty({
    example: '400001',
    description: 'Must exist in GET /locations/pincodes/:pincode.',
  })
  @Matches(/^[1-9]\d{5}$/, { message: 'pincode must be exactly 6 digits' })
  pincode: string;

  @ApiPropertyOptional({ example: '+919876543210' })
  @IsOptional()
  @IsPhoneNumber('IN')
  phone?: string;

  @ApiPropertyOptional({ example: false })
  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;
}
