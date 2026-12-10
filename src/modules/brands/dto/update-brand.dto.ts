import { ApiPropertyOptional, OmitType, PartialType } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import { CreateBrandDto } from './create-brand.dto';

export class UpdateBrandDto extends PartialType(
  OmitType(CreateBrandDto, ['isActive', 'description'] as const),
) {
  @ApiPropertyOptional({
    maxLength: 1000,
    nullable: true,
    description: 'Send null or an empty string to clear',
  })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string | null;
}
