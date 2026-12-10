import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString } from 'class-validator';

/**
 * Phone and email are not editable here. Use POST /auth/contact/otp/send and
 * /auth/contact/otp/verify so the new value is verified by OTP first.
 */
export class UpdateUserDto {
  @ApiPropertyOptional({ example: 'John Doe' })
  @IsOptional()
  @IsString()
  name?: string;

  @ApiPropertyOptional({ example: 'fcm-token-string' })
  @IsOptional()
  @IsString()
  fcmToken?: string;
}
