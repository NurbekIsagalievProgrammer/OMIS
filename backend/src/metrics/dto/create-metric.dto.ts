import {
  IsNotEmpty,
  IsString,
  IsNumber,
  Min,
  Max,
  Matches,
} from 'class-validator';

export class CreateMetricDto {
  @IsNotEmpty()
  @IsString()
  @Matches(/\S/, { message: 'name must contain non-whitespace characters' })
  name: string;

  @IsNumber()
  @Min(0)
  targetValue: number;

  @IsNumber()
  @Min(0)
  @Max(1)
  weight: number;
}
