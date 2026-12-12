import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsArray,
  IsInt,
  IsNumber,
  IsOptional,
  IsPhoneNumber,
  IsString,
  IsUUID,
  IsUrl,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { NormalizePhone } from '../../../common/utils/contact.util';

export class UpdateProfessionalProfileDto {
  @ApiPropertyOptional({ example: 'Ravi Kumar', maxLength: 120 })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  displayName?: string;

  @ApiPropertyOptional({
    example: 'Award-winning interior designer from Bangalore',
    maxLength: 160,
  })
  @IsOptional()
  @IsString()
  @MaxLength(160)
  tagline?: string;

  @ApiPropertyOptional({
    example: '15+ years of experience in residential and commercial interiors.',
    maxLength: 2000,
  })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  bio?: string;

  @ApiPropertyOptional({ example: 'Bangalore' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  city?: string;

  @ApiPropertyOptional({ example: 'Karnataka' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  state?: string;

  @ApiPropertyOptional({ example: '560001' })
  @IsOptional()
  @IsString()
  @MaxLength(10)
  pincode?: string;

  @ApiPropertyOptional({ example: 12.9716, minimum: -90, maximum: 90 })
  @IsOptional()
  @IsNumber()
  @Min(-90)
  @Max(90)
  latitude?: number;

  @ApiPropertyOptional({ example: 77.5946, minimum: -180, maximum: 180 })
  @IsOptional()
  @IsNumber()
  @Min(-180)
  @Max(180)
  longitude?: number;

  @ApiPropertyOptional({ example: 15 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(60)
  experienceYears?: number;

  @ApiPropertyOptional({ example: 'https://ravikumar.in' })
  @IsOptional()
  @IsUrl()
  websiteUrl?: string;

  @ApiPropertyOptional({ example: 'https://instagram.com/ravikumar' })
  @IsOptional()
  @IsUrl()
  instagramUrl?: string;

  @ApiPropertyOptional({
    example: '+919876543210',
    description:
      'Business contact number shown on the public profile. Indian numbers; stored as E.164 (+91XXXXXXXXXX).',
  })
  @IsOptional()
  @NormalizePhone()
  @IsPhoneNumber('IN')
  contactPhone?: string;

  @ApiPropertyOptional({
    example: '2nd Floor, 14 MG Road, Indiranagar',
    maxLength: 300,
    description:
      'Business street address. City, state and pincode are separate fields.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  address?: string;

  @ApiPropertyOptional({
    example: 2012,
    minimum: 1900,
    description: 'Year the business was established. Cannot be in the future.',
  })
  @IsOptional()
  @IsInt()
  @Min(1900)
  establishedYear?: number;

  @ApiPropertyOptional({
    example: 120,
    minimum: 0,
    maximum: 100000,
    description:
      'Self-reported number of projects completed (not the portfolio project count).',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100000)
  projectsCompleted?: number;

  /** UUID list of professional category IDs to link to this profile. */
  @ApiPropertyOptional({
    type: [String],
    description: 'Array of ProfessionalCategory IDs (max 5 by default)',
    example: ['uuid-1', 'uuid-2'],
  })
  @IsOptional()
  @IsArray()
  @IsUUID(undefined, { each: true })
  categoryIds?: string[];
}
