import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsDateString,
  IsOptional,
  IsUUID,
  ValidateNested,
} from 'class-validator';
import { SECTION_MAX_ITEMS } from '../homepage-sections.constants';

export class HomepageSectionItemDto {
  @ApiProperty({
    example: 'a1b2c3d4-e5f6-7890-abcd-ef1234567890',
    description:
      'Product, vendor profile, professional profile or coupon id, matching the section',
  })
  @IsUUID()
  entityId!: string;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    example: '2026-12-20T00:00:00.000Z',
    description: 'Show from this time. Omit or null to show immediately.',
  })
  @IsOptional()
  @IsDateString()
  startsAt?: string | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    example: '2027-01-20T00:00:00.000Z',
    description: 'Hide after this time. Omit or null for no end.',
  })
  @IsOptional()
  @IsDateString()
  endsAt?: string | null;
}

export class SaveHomepageSectionDto {
  @ApiProperty({
    type: [HomepageSectionItemDto],
    maxItems: SECTION_MAX_ITEMS,
    description:
      'The full list in display order. Replaces the saved list; an empty array clears it.',
  })
  @IsArray()
  @ArrayMaxSize(SECTION_MAX_ITEMS)
  @ArrayUnique((item: HomepageSectionItemDto) => item?.entityId, {
    message: 'items must not repeat an entityId',
  })
  @ValidateNested({ each: true })
  @Type(() => HomepageSectionItemDto)
  items!: HomepageSectionItemDto[];
}
