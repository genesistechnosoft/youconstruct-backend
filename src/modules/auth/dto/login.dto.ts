import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString } from 'class-validator';
import { ContactDto } from './contact.dto';

/** Customer password login: exactly one of phone or email, plus password. */
export class LoginDto extends ContactDto {
  @ApiProperty({ example: 'password123' })
  @IsString()
  @IsNotEmpty()
  password!: string;
}
