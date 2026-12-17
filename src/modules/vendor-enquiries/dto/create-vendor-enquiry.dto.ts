import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsOptional,
  IsPhoneNumber,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
} from 'class-validator';
import { ToStringArray } from '../../../common/utils/array-transform.util';
import { NormalizePhone } from '../../../common/utils/contact.util';
import { MAX_VENDORS_PER_ENQUIRY } from '../vendor-enquiries.constants';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

/** Multipart fields. Photos are sent as `images` files. */
export class CreateVendorEnquiryDto {
  @ApiProperty({
    type: [String],
    format: 'uuid',
    minItems: 1,
    maxItems: MAX_VENDORS_PER_ENQUIRY,
    description: 'Vendors to ask, from GET /vendors. Repeat the field.',
  })
  @ToStringArray()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_VENDORS_PER_ENQUIRY)
  @ArrayUnique()
  @IsUUID(undefined, { each: true })
  vendorIds!: string[];

  @ApiPropertyOptional({
    example: '200 bags of OPC 53 cement and 2 tonnes of 12mm TMT bars',
    maxLength: 2000,
    description: 'Required when no photo is sent.',
  })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(2000)
  details?: string;

  @ApiProperty({
    example: '+919876543210',
    description: 'Shared with the picked vendors. Stored as E.164.',
  })
  @NormalizePhone()
  @IsPhoneNumber('IN')
  phone!: string;

  @ApiProperty({ format: 'uuid', description: 'City id from /locations' })
  @IsUUID()
  cityId!: string;

  @ApiProperty({
    example: '400001',
    description: 'Must exist in GET /locations/pincodes/:pincode.',
  })
  @Matches(/^[1-9]\d{5}$/, { message: 'pincode must be exactly 6 digits' })
  pincode!: string;

  @ApiPropertyOptional({ example: 'Plot 12, MG Road', maxLength: 300 })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(300)
  addressLine?: string;
}
