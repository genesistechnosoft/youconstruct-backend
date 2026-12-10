import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsEmail, IsPhoneNumber, ValidateIf } from 'class-validator';
import {
  NormalizeEmail,
  NormalizePhone,
} from '../../../common/utils/contact.util';

/**
 * Exactly one of phone or email (the service enforces "exactly one").
 * Phone is normalized to E.164 (+91...), email is trimmed and lowercased.
 */
export class ContactDto {
  @ApiPropertyOptional({
    example: '+919876543210',
    description:
      'Indian mobile number. 9876543210, 09876543210 and +91 98765 43210 are all accepted and stored as +919876543210. Send exactly one of phone or email.',
  })
  @NormalizePhone()
  @ValidateIf((o: ContactDto) => o.phone !== undefined && o.phone !== null)
  @IsPhoneNumber('IN')
  phone?: string;

  @ApiPropertyOptional({
    example: 'john@example.com',
    description:
      'Email address, trimmed and lowercased. Send exactly one of phone or email.',
  })
  @NormalizeEmail()
  @ValidateIf((o: ContactDto) => o.email !== undefined && o.email !== null)
  @IsEmail()
  email?: string;
}
