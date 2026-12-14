import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, Matches } from 'class-validator';

export const STEP_UP_PURPOSE_VALUES = [
  'BANK_ACCOUNT_CHANGE',
  'PAYOUT_REQUEST',
  'CONTACT_CHANGE',
] as const;

export type StepUpPurposeDto = (typeof STEP_UP_PURPOSE_VALUES)[number];

export const STEP_UP_VIA_VALUES = ['PHONE', 'EMAIL'] as const;
export type StepUpViaDto = (typeof STEP_UP_VIA_VALUES)[number];

export class SendStepUpOtpDto {
  @ApiProperty({ enum: STEP_UP_PURPOSE_VALUES })
  @IsIn(STEP_UP_PURPOSE_VALUES)
  purpose!: StepUpPurposeDto;

  @ApiPropertyOptional({
    enum: STEP_UP_VIA_VALUES,
    default: 'PHONE',
    description:
      'Where the OTP goes: the verified phone (default) or the verified email. EMAIL is allowed only for CONTACT_CHANGE. Send the same value to verify.',
  })
  @IsOptional()
  @IsIn(STEP_UP_VIA_VALUES)
  via?: StepUpViaDto;
}

export class VerifyStepUpOtpDto extends SendStepUpOtpDto {
  @ApiProperty({ example: '123456' })
  @IsString()
  @Matches(/^\d{6}$/)
  otp!: string;
}
