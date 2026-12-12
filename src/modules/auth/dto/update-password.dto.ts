import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

/** Set (no password yet) or change (has one) the signed-in user's password. */
export class UpdatePasswordDto {
  @ApiProperty({
    example: 'newpass123',
    minLength: 8,
    description:
      'Customers: min 8 characters. Dashboard roles: min 12 with upper, lower, number and symbol.',
  })
  @IsString()
  @IsNotEmpty()
  @MinLength(8)
  @MaxLength(128)
  newPassword!: string;

  @ApiPropertyOptional({
    example: 'oldpass123',
    description:
      'Required when the account already has a password (session.user.hasPassword = true). Ignored when it has none.',
  })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  currentPassword?: string;
}
