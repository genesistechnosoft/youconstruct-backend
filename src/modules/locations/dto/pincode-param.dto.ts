import { ApiProperty } from '@nestjs/swagger';
import { Matches } from 'class-validator';

export class PincodeParamDto {
  @ApiProperty({ example: '143001' })
  @Matches(/^[1-9]\d{5}$/, { message: 'pincode must be exactly 6 digits' })
  pincode!: string;
}
