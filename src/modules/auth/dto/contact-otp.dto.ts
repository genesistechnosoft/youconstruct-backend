import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsOptional, IsString, Matches } from 'class-validator';
import { ContactDto } from './contact.dto';

/** Add or change the signed-in user's phone or email. */
export class SendContactOtpDto extends ContactDto {
  @ApiPropertyOptional({
    description:
      'Required only when replacing a phone/email that is already verified. Get it from POST /auth/step-up/send + /auth/step-up/verify with purpose CONTACT_CHANGE (OTP to the current phone). Valid 5 minutes; send the same token to send and verify.',
  })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  stepUpToken?: string;
}

export class VerifyContactOtpDto extends SendContactOtpDto {
  @ApiProperty({ example: '123456', description: '6-digit OTP' })
  @IsString()
  @Matches(/^\d{6}$/, { message: 'otp must be 6 digits' })
  otp!: string;
}
