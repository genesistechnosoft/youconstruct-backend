import { ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { IsBoolean, IsOptional } from 'class-validator';
import { CreateBannerDto } from './create-banner.dto';
import { ToBoolean } from '../../../common/utils/boolean-transform.util';

export class UpdateBannerDto extends PartialType(CreateBannerDto) {
  @ApiPropertyOptional({
    example: false,
    description:
      'true clears the web image when webImage is omitted. A new webImage replaces it instead. Omitted or false leaves the current web image.',
  })
  @IsOptional()
  @ToBoolean()
  @IsBoolean()
  removeWebImage?: boolean;

  @ApiPropertyOptional({
    example: true,
    description:
      'true clears the app image when appImage is omitted. A new appImage replaces it instead. Omitted or false leaves the current app image.',
  })
  @IsOptional()
  @ToBoolean()
  @IsBoolean()
  removeAppImage?: boolean;
}
