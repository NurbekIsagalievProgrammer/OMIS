import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class ReviewsService {
  constructor(private readonly prisma: PrismaService) {}

  private toMonthPeriodUtc(period: Date): Date {
    return new Date(Date.UTC(period.getUTCFullYear(), period.getUTCMonth(), 1));
  }

  private toMonthKeyUtc(period: Date): string {
    const year = period.getUTCFullYear();
    const month = String(period.getUTCMonth() + 1).padStart(2, '0');
    return `${year}-${month}`;
  }

  async create(
    userId: string,
    metricId: string,
    factValue: number,
    periodStr: string,
  ) {
    const period = new Date(periodStr);
    if (Number.isNaN(period.getTime())) {
      throw new BadRequestException('Invalid period');
    }
    const monthPeriod = this.toMonthPeriodUtc(period);

    // Verify user exists
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || user.deletedAt) throw new NotFoundException('User not found');

    // Verify metric exists
    const metric = await this.prisma.metric.findUnique({
      where: { id: metricId },
    });
    if (!metric) throw new NotFoundException('Metric not found');

    // ТЗ Check: "Сумма всех весов одного юзера не должна превышать 1.0"
    // We check if this new review would push the sum of weights for this period over 1.0
    const existingReviews = await this.prisma.review.findMany({
      where: { userId, period: monthPeriod },
      include: { metric: true },
    });

    const currentWeight = existingReviews.reduce(
      (sum, r) => sum + r.metric.weight,
      0,
    );
    const isUpdatingSameMetric = existingReviews.some(
      (r) => r.metricId === metricId,
    );

    if (!isUpdatingSameMetric && currentWeight + metric.weight > 1.0) {
      throw new BadRequestException(
        `Total metrics weight for this period exceeds 1.0 (current: ${currentWeight}, adding: ${metric.weight})`,
      );
    }

    return this.prisma.review.upsert({
      where: {
        unique_review_per_period: {
          userId,
          metricId,
          period: monthPeriod,
        },
      },
      update: { factValue },
      create: {
        userId,
        metricId,
        factValue,
        period: monthPeriod,
      },
    });
  }

  async getMyPerformance(userId: string) {
    const reviews = await this.prisma.review.findMany({
      where: { userId },
      include: { metric: true },
      orderBy: { period: 'desc' },
    });

    if (reviews.length === 0) {
      return { performanceByMonth: [] };
    }

    type PerformanceRow = {
      metric: string;
      target: number;
      fact: number;
      weight: number;
      performance: number;
    };

    type PerformanceGroup = {
      period: string;
      reviews: PerformanceRow[];
      kpi: number;
    };

    const grouped = reviews.reduce<Record<string, PerformanceGroup>>(
      (acc, review) => {
        const key = this.toMonthKeyUtc(review.period); // YYYY-MM (UTC)
        if (!acc[key]) acc[key] = { period: key, reviews: [], kpi: 0 };

        const ratio =
          review.metric.targetValue > 0
            ? Math.min(review.factValue / review.metric.targetValue, 1.0)
            : 0;

        acc[key].reviews.push({
          metric: review.metric.name,
          target: review.metric.targetValue,
          fact: review.factValue,
          weight: review.metric.weight,
          performance: Math.round(ratio * 100 * 100) / 100,
        });

        acc[key].kpi += ratio * review.metric.weight;
        return acc;
      },
      {},
    );

    const performanceByMonth = Object.values(grouped).map((group) => ({
      ...group,
      kpiPercentage: Math.round(Math.min(group.kpi, 1) * 100 * 100) / 100,
    }));

    return { performanceByMonth };
  }
}
