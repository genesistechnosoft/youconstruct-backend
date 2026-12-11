import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { ReelAuthorType } from '../../../../generated/prisma/client.js';

export class ReelCursorQueryDto {
  @ApiPropertyOptional({
    description:
      'Opaque cursor from the previous page (meta.nextCursor). Omit for the first page.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  cursor?: string;

  @ApiPropertyOptional({ example: 10, default: 10, maximum: 50 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit = 10;
}

export class ReelFeedQueryDto extends ReelCursorQueryDto {
  @ApiPropertyOptional({
    enum: ReelAuthorType,
    description:
      'Feed tab: omit for all reels, VENDOR for store reels only, PROFESSIONAL for professional reels only.',
  })
  @IsOptional()
  @IsEnum(ReelAuthorType)
  authorType?: ReelAuthorType;

  @ApiPropertyOptional({
    description: "Only this vendor's reels (store page). Vendor profile id.",
  })
  @IsOptional()
  @IsUUID()
  vendorId?: string;

  @ApiPropertyOptional({
    description:
      "Only this professional's reels (profile page). Professional profile id.",
  })
  @IsOptional()
  @IsUUID()
  professionalId?: string;
}
