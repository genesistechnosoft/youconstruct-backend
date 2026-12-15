import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import {
  SEARCH_LIMIT_DEFAULT,
  SEARCH_LIMIT_MAX,
  SEARCH_PER_TYPE_DEFAULT,
  SEARCH_PER_TYPE_MAX,
  SEARCH_QUERY_MAX_LENGTH,
  SEARCH_QUERY_MIN_LENGTH,
  SearchType,
} from '../search.constants';

export class SearchQueryDto {
  @ApiProperty({
    example: 'marble',
    minLength: SEARCH_QUERY_MIN_LENGTH,
    maxLength: SEARCH_QUERY_MAX_LENGTH,
    description: 'Search text. Trimmed; whitespace collapsed.',
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value,
  )
  @IsString()
  @MinLength(SEARCH_QUERY_MIN_LENGTH)
  @MaxLength(SEARCH_QUERY_MAX_LENGTH)
  q!: string;

  @ApiPropertyOptional({
    enum: SearchType,
    description:
      'Omit for grouped results across all types; set for one paginated type.',
  })
  @IsOptional()
  @IsEnum(SearchType)
  type?: SearchType;

  @ApiPropertyOptional({
    example: SEARCH_PER_TYPE_DEFAULT,
    default: SEARCH_PER_TYPE_DEFAULT,
    maximum: SEARCH_PER_TYPE_MAX,
    description: 'Grouped mode only: results per type. Ignored with `type`.',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(SEARCH_PER_TYPE_MAX)
  perType = SEARCH_PER_TYPE_DEFAULT;

  @ApiPropertyOptional({
    example: 1,
    default: 1,
    description: 'Single-type mode only. Ignored without `type`.',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = 1;

  @ApiPropertyOptional({
    example: SEARCH_LIMIT_DEFAULT,
    default: SEARCH_LIMIT_DEFAULT,
    maximum: SEARCH_LIMIT_MAX,
    description: 'Single-type mode only. Ignored without `type`.',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(SEARCH_LIMIT_MAX)
  limit = SEARCH_LIMIT_DEFAULT;
}
