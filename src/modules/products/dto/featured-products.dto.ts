import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsInt,
  IsOptional,
  IsUUID,
  Max,
  Min,
} from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';

export class FeaturedProductsDto {
  @ApiPropertyOptional({
    type: [String],
    isArray: true,
    description: 'Only featured products in these categories (max 50).',
    example: ['a1b2c3d4-e5f6-7890-abcd-ef1234567890'],
  })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => {
    if (value === undefined || value === null || value === '') return undefined;
    const ids = (Array.isArray(value) ? value : [value])
      .map((item) => (typeof item === 'string' ? item.trim() : ''))
      .filter((id) => id.length > 0);
    return ids.length > 0 ? ids : undefined;
  })
  @IsUUID('4', { each: true })
  @ArrayMaxSize(50)
  categoryIds?: string[];

  @ApiPropertyOptional({
    description: 'Only featured products of this brand.',
    example: 'b1c2d3e4-f5a6-7890-abcd-ef1234567890',
  })
  @IsOptional()
  @IsUUID()
  brandId?: string;

  @ApiPropertyOptional({ example: 1, default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = 1;

  @ApiPropertyOptional({ example: 20, default: 20, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 20;
}
