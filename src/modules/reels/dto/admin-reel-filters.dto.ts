import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';
import {
  ReelAuthorType,
  ReelStatus,
} from '../../../../generated/prisma/client.js';
import { ReelFiltersDto } from './reel-filters.dto';

export class AdminReelFiltersDto extends ReelFiltersDto {
  @ApiPropertyOptional({
    enum: ReelStatus,
    description:
      'Omit to list every status except UPLOADING. PENDING_REVIEW is ordered oldest first (review queue).',
  })
  @IsOptional()
  @IsEnum(ReelStatus)
  declare status?: ReelStatus;

  @ApiPropertyOptional({ enum: ReelAuthorType })
  @IsOptional()
  @IsEnum(ReelAuthorType)
  authorType?: ReelAuthorType;

  @ApiPropertyOptional({ description: 'Only reels from this vendor profile.' })
  @IsOptional()
  @IsUUID()
  vendorProfileId?: string;

  @ApiPropertyOptional({
    description: 'Only reels from this professional profile.',
  })
  @IsOptional()
  @IsUUID()
  professionalProfileId?: string;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => {
    if (value === 'true' || value === true) return true;
    if (value === 'false' || value === false) return false;
    return value as boolean | undefined;
  })
  @IsBoolean()
  isOnLegalHold?: boolean;

  @ApiPropertyOptional({
    example: 'wardrobe',
    description:
      'Exact share code, or case-insensitive match on caption, store name or professional name.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;
}
