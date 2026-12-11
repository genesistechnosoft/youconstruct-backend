import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import {
  REEL_CAPTION_MAX_LENGTH,
  REEL_MAX_PRODUCT_TAGS,
} from '../reels.constants';
import { trimCaption } from './create-reel.dto';

class UpdateReelBaseDto {
  @ApiPropertyOptional({
    example: 'Updated caption',
    maxLength: REEL_CAPTION_MAX_LENGTH,
    nullable: true,
    description: 'Send null or a blank string to clear the caption.',
  })
  @IsOptional()
  @Transform(trimCaption)
  @IsString()
  @MaxLength(REEL_CAPTION_MAX_LENGTH)
  caption?: string | null;
}

export class UpdateVendorReelDto extends UpdateReelBaseDto {
  @ApiPropertyOptional({
    type: [String],
    maxItems: REEL_MAX_PRODUCT_TAGS,
    description:
      'Replaces all product tags, in display order. Send [] to remove all tags.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(REEL_MAX_PRODUCT_TAGS)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  productIds?: string[];
}

export class UpdateProfessionalReelDto extends UpdateReelBaseDto {
  @ApiPropertyOptional({
    example: '7a2e1c4d-2222-4b3c-8d4e-123456789abc',
    nullable: true,
    description:
      'Link one of your APPROVED, active projects. Send null to unlink.',
  })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsUUID()
  projectId?: string | null;
}
