import { ApiProperty } from '@nestjs/swagger';
import { IsIn } from 'class-validator';
import { ContactDto } from './contact.dto';

export const AUTH_OTP_PURPOSES = ['AUTH', 'RESET_PASSWORD'] as const;
export type AuthOtpPurpose = (typeof AUTH_OTP_PURPOSES)[number];

export class SendOtpDto extends ContactDto {
  @ApiProperty({
    example: 'AUTH',
    enum: AUTH_OTP_PURPOSES,
    description:
      'AUTH: customer login or signup (one flow). RESET_PASSWORD: forgot password for an existing account.',
  })
  @IsIn(AUTH_OTP_PURPOSES)
  purpose!: AuthOtpPurpose;
}
