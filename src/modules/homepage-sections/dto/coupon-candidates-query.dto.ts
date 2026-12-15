import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { CouponScope } from '../../../../generated/prisma/client.js';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';

export class CouponCandidatesQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({
    example: 'SAVE',
    description: 'Matches coupon code or vendor business name',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @ApiPropertyOptional({ enum: CouponScope })
  @IsOptional()
  @IsEnum(CouponScope)
  scope?: CouponScope;
}
