import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class SelectVendorDto {
  @ApiProperty({ format: 'uuid', description: 'A vendor who has quoted' })
  @IsUUID()
  vendorId!: string;
}

/** Multipart fields. The optional document is sent as a `file`. */
export class SendQuotationDto {
  @ApiProperty({ example: 12500.5, minimum: 1, description: 'Total in INR' })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(1)
  @Max(9999999999.99)
  amount!: number;

  @ApiPropertyOptional({
    example: 'Includes delivery',
    maxLength: 1000,
    description: 'Leave out to clear the current note.',
  })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(1000)
  note?: string;
}

export class RemoveVendorEnquiryDto {
  @ApiProperty({
    example: 'Spam enquiry',
    maxLength: 500,
    description: 'Shown to the customer.',
  })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  removalReason!: string;
}
