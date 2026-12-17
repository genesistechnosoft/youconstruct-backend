import { ApiProperty } from '@nestjs/swagger';

export class CityRefDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Amritsar' })
  name!: string;
}

export class StateRefDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'PB' })
  code!: string;

  @ApiProperty({ example: 'Punjab' })
  name!: string;
}
