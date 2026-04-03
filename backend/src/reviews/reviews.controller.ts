import { Controller, Get, Post, Body, UseGuards } from '@nestjs/common';
import { ReviewsService } from './reviews.service';
import { CreateReviewDto } from './dto/create-review.dto';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';

@Controller()
@UseGuards(JwtAuthGuard)
export class ReviewsController {
  constructor(private readonly reviewsService: ReviewsService) {}

  @Post('reviews')
  @UseGuards(RolesGuard)
  @Roles('ADMIN')
  create(@Body() dto: CreateReviewDto) {
    return this.reviewsService.create(
      dto.userId,
      dto.metricId,
      dto.factValue,
      dto.period,
    );
  }

  @Get('my-performance')
  getMyPerformance(
    @CurrentUser() user: { id: string; email: string; role: string },
  ) {
    return this.reviewsService.getMyPerformance(user.id);
  }
}
