import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';
import { ContactDto } from './contact.dto';
import { AUTH_OTP_PURPOSES, type AuthOtpPurpose } from './send-otp.dto';

export class VerifyOtpDto extends ContactDto {
  @ApiProperty({ example: '123456', description: '6-digit OTP' })
  @IsString()
  @Matches(/^\d{6}$/, { message: 'otp must be 6 digits' })
  otp!: string;

  @ApiProperty({ example: 'AUTH', enum: AUTH_OTP_PURPOSES })
  @IsIn(AUTH_OTP_PURPOSES)
  purpose!: AuthOtpPurpose;

  @ApiPropertyOptional({
    example: 'John Doe',
    description:
      'Required when purpose is AUTH and the account does not exist yet (send returned isNewUser: true). Ignored otherwise.',
  })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name?: string;
}
