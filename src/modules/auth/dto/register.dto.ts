import { ApiProperty } from '@nestjs/swagger';
import {
  IsEmail,
  IsIn,
  IsNotEmpty,
  IsString,
  MinLength,
} from 'class-validator';
import { PlatformRole } from '../../../../generated/prisma/client.js';
import { NormalizeEmail } from '../../../common/utils/contact.util';

const REGISTERABLE_ROLES = [
  PlatformRole.VENDOR,
  PlatformRole.PROFESSIONAL,
] as const;

/**
 * Dashboard self-signup (vendor / professional) with email + password.
 * Customers sign up through OTP purpose AUTH, not this endpoint.
 */
export class RegisterDto {
  @ApiProperty({ example: 'John Doe' })
  @IsString()
  @IsNotEmpty()
  name!: string;

  @ApiProperty({ example: 'vendor@example.com' })
  @NormalizeEmail()
  @IsEmail()
  @IsNotEmpty()
  email!: string;

  @ApiProperty({ example: 'Password@12345', minLength: 12 })
  @IsString()
  @IsNotEmpty()
  @MinLength(8)
  password!: string;

  @ApiProperty({ enum: REGISTERABLE_ROLES })
  @IsIn(REGISTERABLE_ROLES)
  platformRole!: (typeof REGISTERABLE_ROLES)[number];
}
