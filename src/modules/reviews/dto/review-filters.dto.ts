import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsUUID, Max, Min } from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';

export class VendorReviewFiltersDto extends PaginationQueryDto {
  @ApiPropertyOptional({ description: 'Only reviews of this product' })
  @IsOptional()
  @IsUUID()
  productId?: string;

  @ApiPropertyOptional({ example: 1, minimum: 1, maximum: 5 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(5)
  rating?: number;
}

export class AdminReviewFiltersDto extends VendorReviewFiltersDto {
  @ApiPropertyOptional({
    description: "Only reviews of this vendor's products",
  })
  @IsOptional()
  @IsUUID()
  vendorId?: string;
}
