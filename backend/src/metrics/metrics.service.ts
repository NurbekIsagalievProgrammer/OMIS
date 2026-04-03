import {
  Injectable,
  BadRequestException,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class MetricsService {
  constructor(private readonly prisma: PrismaService) {}

  async create(name: string, targetValue: number, weight: number) {
    const normalizedName = name?.trim();
    if (!normalizedName) throw new BadRequestException('Name is required');
    if (targetValue < 0)
      throw new BadRequestException('targetValue must be non-negative');
    if (weight < 0 || weight > 1)
      throw new BadRequestException('weight must be between 0 and 1');
    return this.prisma.metric.create({
      data: { name: normalizedName, targetValue, weight },
    });
  }

  async update(
    id: string,
    name?: string,
    targetValue?: number,
    weight?: number,
  ) {
    const metric = await this.prisma.metric.findUnique({ where: { id } });
    if (!metric) throw new NotFoundException('Metric not found');
    const normalizedName = name === undefined ? undefined : name.trim();
    return this.prisma.metric.update({
      where: { id },
      data: { name: normalizedName, targetValue, weight },
    });
  }

  async remove(id: string): Promise<void> {
    const metric = await this.prisma.metric.findUnique({ where: { id } });
    if (!metric) throw new NotFoundException('Metric not found');
    await this.prisma.metric.delete({ where: { id } });
  }

  async findAll() {
    return this.prisma.metric.findMany();
  }
}
