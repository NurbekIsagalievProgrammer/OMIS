import {
  IsNotEmpty,
  IsNumber,
  IsDateString,
  Min,
  IsUUID,
} from 'class-validator';

export class CreateReviewDto {
  @IsNotEmpty()
  @IsUUID()
  userId: string;

  @IsNotEmpty()
  @IsUUID()
  metricId: string;

  @IsNumber()
  @Min(0)
  factValue: number;

  @IsDateString()
  period: string;
}
