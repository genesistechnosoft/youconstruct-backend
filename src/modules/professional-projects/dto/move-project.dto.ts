import { ApiProperty } from '@nestjs/swagger';
import { IsInt, Min } from 'class-validator';

export class MoveProjectDto {
  @ApiProperty({
    example: 0,
    minimum: 0,
    description:
      'Target 0-based position in my full project list (0 = first). On a paginated list: (page - 1) * limit + indexOnPage. Values past the end move the project to the last position.',
  })
  @IsInt()
  @Min(0)
  sortOrder!: number;
}
