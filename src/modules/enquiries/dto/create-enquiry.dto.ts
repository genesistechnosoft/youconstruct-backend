import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsEnum,
  IsOptional,
  IsPhoneNumber,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from 'class-validator';
import { BudgetRange } from '../../../../generated/prisma/client.js';
import { NormalizePhone } from '../../../common/utils/contact.util';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class CreateEnquiryDto {
  @ApiProperty({ description: 'ID of an approved professional profile' })
  @IsUUID()
  professionalId!: string;

  @ApiProperty({
    example: 'I want to redo the interiors of my 3BHK in Indiranagar.',
    minLength: 10,
    maxLength: 1000,
  })
  @Transform(trim)
  @IsString()
  @MinLength(10)
  @MaxLength(1000)
  message!: string;

  @ApiProperty({
    example: '+919876543210',
    description:
      'Number the professional should call. Indian numbers; stored as E.164.',
  })
  @NormalizePhone()
  @IsPhoneNumber('IN')
  phone!: string;

  @ApiPropertyOptional({ example: 'Bangalore', maxLength: 100 })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(100)
  city?: string;

  @ApiPropertyOptional({ enum: BudgetRange })
  @IsOptional()
  @IsEnum(BudgetRange)
  budgetRange?: BudgetRange;
}
