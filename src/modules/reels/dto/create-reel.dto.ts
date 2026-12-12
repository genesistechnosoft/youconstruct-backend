import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  REEL_CAPTION_MAX_LENGTH,
  REEL_MAX_PRODUCT_TAGS,
  REEL_POSTER_MAX_BYTES,
  REEL_POSTER_MIME_TYPES,
  REEL_VIDEO_MIME_TYPES,
} from '../reels.constants';

/** Trims captions and turns empty / blank strings into null. */
export const trimCaption = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
};

export class ReelVideoFileDto {
  @ApiProperty({ enum: REEL_VIDEO_MIME_TYPES, example: 'video/mp4' })
  @IsIn(REEL_VIDEO_MIME_TYPES)
  mimeType!: (typeof REEL_VIDEO_MIME_TYPES)[number];

  @ApiProperty({
    example: 11534336,
    description:
      'Exact size in bytes of the compressed file the app will upload. The upload URL only accepts this size. Upper limit is the reels.maxUploadMb platform setting.',
  })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  sizeBytes!: number;
}

export class ReelPosterFileDto {
  @ApiProperty({ enum: REEL_POSTER_MIME_TYPES, example: 'image/jpeg' })
  @IsIn(REEL_POSTER_MIME_TYPES)
  mimeType!: (typeof REEL_POSTER_MIME_TYPES)[number];

  @ApiProperty({
    example: 85000,
    maximum: REEL_POSTER_MAX_BYTES,
    description: 'Exact size in bytes of the poster image (max 1 MB).',
  })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(REEL_POSTER_MAX_BYTES)
  sizeBytes!: number;
}

class CreateReelBaseDto {
  @ApiPropertyOptional({
    example: 'Walnut veneer wardrobe install in a 3BHK',
    maxLength: REEL_CAPTION_MAX_LENGTH,
    description: 'Plain text. Blank becomes null.',
  })
  @IsOptional()
  @Transform(trimCaption)
  @IsString()
  @MaxLength(REEL_CAPTION_MAX_LENGTH)
  caption?: string | null;

  @ApiProperty({ type: ReelVideoFileDto })
  @ValidateNested()
  @Type(() => ReelVideoFileDto)
  video!: ReelVideoFileDto;

  @ApiProperty({ type: ReelPosterFileDto })
  @ValidateNested()
  @Type(() => ReelPosterFileDto)
  poster!: ReelPosterFileDto;
}

export class CreateVendorReelDto extends CreateReelBaseDto {
  @ApiPropertyOptional({
    type: [String],
    maxItems: REEL_MAX_PRODUCT_TAGS,
    example: ['3f1b2c4d-1111-4a2b-9c3d-123456789abc'],
    description:
      'Up to 5 of your own ACTIVE products to tag ("shop this reel"), in display order.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(REEL_MAX_PRODUCT_TAGS)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  productIds?: string[];
}

export class CreateProfessionalReelDto extends CreateReelBaseDto {
  @ApiPropertyOptional({
    example: '7a2e1c4d-2222-4b3c-8d4e-123456789abc',
    description: 'One of your own APPROVED, active portfolio projects.',
  })
  @IsOptional()
  @IsUUID()
  projectId?: string;
}
