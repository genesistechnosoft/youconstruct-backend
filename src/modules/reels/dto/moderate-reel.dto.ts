import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsNotEmpty,
  IsString,
  MaxLength,
  ValidateIf,
} from 'class-validator';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class RejectReelDto {
  @ApiProperty({
    example: 'Video shows a competitor brand logo throughout.',
    maxLength: 500,
    description: 'Shown to the author.',
  })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  rejectionReason!: string;
}

export class RemoveReelDto {
  @ApiProperty({
    example: 'Reported for misleading product claims.',
    maxLength: 500,
    description: 'Shown to the author.',
  })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  removalReason!: string;
}

export class SetReelLegalHoldDto {
  @ApiProperty({
    example: true,
    description:
      'true stops the retention purge for this reel; false lets it resume.',
  })
  @IsBoolean()
  isOnLegalHold!: boolean;

  @ApiPropertyOptional({
    example: 'Consumer court case #1234 — keep until resolved.',
    maxLength: 500,
    description:
      'Required when isOnLegalHold is true. Optional note when releasing. Admin-only, not shown to the author.',
  })
  @ValidateIf(
    (dto: SetReelLegalHoldDto) =>
      dto.isOnLegalHold === true || dto.reason !== undefined,
  )
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason?: string;
}
