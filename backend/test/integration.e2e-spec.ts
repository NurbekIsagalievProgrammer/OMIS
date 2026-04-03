import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import * as request from 'supertest';
import { AppModule } from './../src/app.module';
import { PrismaService } from './../src/prisma/prisma.service';

process.env.JWT_SECRET = 'test-secret';
process.env.DATABASE_URL = 'mysql://root:pass@localhost:3306/db';

type UserRow = {
  id: string;
  email: string;
  password: string;
  role: 'ADMIN' | 'USER';
  deletedAt: Date | null;
};

type MetricRow = {
  id: string;
  name: string;
  targetValue: number;
  weight: number;
};

type ReviewRow = {
  id: string;
  userId: string;
  metricId: string;
  factValue: number;
  period: Date;
};

function createMockPrismaService() {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { randomUUID } = require('crypto') as typeof import('crypto');

  const users = new Map<string, UserRow>();
  const metrics = new Map<string, MetricRow>();
  const reviews = new Map<string, ReviewRow>(); // key: userId|metricId|periodMs

  const userModel = {
    findUnique: jest.fn(async ({ where }: any) => {
      if (where?.id) return users.get(where.id) ?? null;
      if (where?.email) {
        const email = String(where.email);
        for (const u of users.values()) {
          if (u.email === email) return u;
        }
        return null;
      }
      return null;
    }),
    create: jest.fn(async ({ data }: any) => {
      const row: UserRow = {
        id: randomUUID(),
        email: String(data.email),
        password: String(data.password),
        role: data.role === 'ADMIN' ? 'ADMIN' : 'USER',
        deletedAt: null,
      };
      users.set(row.id, row);
      return row;
    }),
    count: jest.fn(async () => users.size),
    update: jest.fn(async ({ where, data, select }: any) => {
      const existing = users.get(where.id);
      if (!existing) throw new Error('User not found');
      const updated: UserRow = {
        ...existing,
        deletedAt: data.deletedAt ?? existing.deletedAt,
      };
      users.set(updated.id, updated);
      if (select) {
        const out: any = {};
        for (const key of Object.keys(select)) {
          if (select[key]) out[key] = (updated as any)[key];
        }
        return out;
      }
      return updated;
    }),
    delete: jest.fn(async ({ where }: any) => {
      const existing = users.get(where.id);
      if (!existing) throw new Error('User not found');
      users.delete(where.id);
      return existing;
    }),
  };

  const metricModel = {
    findUnique: jest.fn(async ({ where }: any) => {
      return metrics.get(where.id) ?? null;
    }),
    create: jest.fn(async ({ data }: any) => {
      const row: MetricRow = {
        id: randomUUID(),
        name: String(data.name),
        targetValue: Number(data.targetValue),
        weight: Number(data.weight),
      };
      metrics.set(row.id, row);
      return row;
    }),
    findMany: jest.fn(async () => Array.from(metrics.values())),
    deleteMany: jest.fn(async ({ where }: any) => {
      const ids: string[] = where?.id?.in ?? [];
      let count = 0;
      for (const id of ids) {
        if (metrics.delete(id)) count += 1;
      }
      return { count };
    }),
  };

  const reviewModel = {
    findMany: jest.fn(async (args: any) => {
      const where = args?.where ?? {};
      const includeMetric = Boolean(args?.include?.metric);
      let rows = Array.from(reviews.values());
      if (where.userId) rows = rows.filter((r) => r.userId === where.userId);
      if (where.period) {
        const t = new Date(where.period).getTime();
        rows = rows.filter((r) => r.period.getTime() === t);
      }
      if (args?.orderBy?.period === 'desc') {
        rows.sort((a, b) => b.period.getTime() - a.period.getTime());
      }
      if (!includeMetric) return rows;
      return rows.map((r) => ({
        ...r,
        metric: metrics.get(r.metricId),
      }));
    }),
    upsert: jest.fn(async ({ where, update, create }: any) => {
      const keyObj = where.unique_review_per_period;
      const key = `${keyObj.userId}|${keyObj.metricId}|${new Date(
        keyObj.period,
      ).getTime()}`;
      const existing = reviews.get(key);
      if (existing) {
        const updated: ReviewRow = { ...existing, factValue: update.factValue };
        reviews.set(key, updated);
        return updated;
      }
      const row: ReviewRow = {
        id: randomUUID(),
        userId: String(create.userId),
        metricId: String(create.metricId),
        factValue: Number(create.factValue),
        period: new Date(create.period),
      };
      reviews.set(key, row);
      return row;
    }),
    deleteMany: jest.fn(async ({ where }: any) => {
      const userId: string | undefined = where?.userId;
      let count = 0;
      for (const [key, r] of reviews.entries()) {
        if (!userId || r.userId === userId) {
          reviews.delete(key);
          count += 1;
        }
      }
      return { count };
    }),
  };

  return {
    $connect: jest.fn(),
    $disconnect: jest.fn(),
    user: userModel,
    metric: metricModel,
    review: reviewModel,
  };
}

describe('KPI System Integration Flow (Mocked Prisma)', () => {
  let app: INestApplication;
  let adminToken: string;
  let userToken: string;
  let userId: string;
  let metric1Id: string;
  let metric2Id: string;

  const testEmailAdmin = `admin_${Date.now()}@test.com`;
  const testEmailUser = `user_${Date.now()}@test.com`;

  beforeAll(async () => {
    const mockPrisma = createMockPrismaService();
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(mockPrisma)
      .compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe());
    await app.init();
  });

  it('1. Register Admin', async () => {
    const res = await request(app.getHttpServer()).post('/auth/register').send({
      email: testEmailAdmin,
      password: 'Password123!',
      role: 'ADMIN',
    });
    expect(res.status).toBe(201);
  });

  it('2. Login Admin', async () => {
    const res = await request(app.getHttpServer()).post('/auth/login').send({
      email: testEmailAdmin,
      password: 'Password123!',
    });
    expect(res.status).toBe(201);
    adminToken = res.body.access_token;
    expect(adminToken).toBeDefined();
  });

  it('3. Create Metrics (Admin)', async () => {
    const res1 = await request(app.getHttpServer())
      .post('/metrics')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Coding Tasks',
        targetValue: 10,
        weight: 0.6,
      });
    expect(res1.status).toBe(201);
    metric1Id = res1.body.id;

    const res2 = await request(app.getHttpServer())
      .post('/metrics')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Help Desk',
        targetValue: 100,
        weight: 0.4,
      });
    expect(res2.status).toBe(201);
    metric2Id = res2.body.id;
  });

  it('4. Register User', async () => {
    const res = await request(app.getHttpServer()).post('/auth/register').send({
      email: testEmailUser,
      password: 'UserPass123!',
      role: 'USER',
    });
    expect(res.status).toBe(201);
    userId = res.body.id;
  });

  it('5. Post Reviews for User (Admin)', async () => {
    const period = new Date().toISOString();

    // Coding Tasks: target 10, fact 8 -> 80% of 0.6 = 0.48
    await request(app.getHttpServer())
      .post('/reviews')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        userId,
        metricId: metric1Id,
        factValue: 8,
        period,
      })
      .expect(201);

    // Help Desk: target 100, fact 120 -> 100% (capped) of 0.4 = 0.4
    await request(app.getHttpServer())
      .post('/reviews')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        userId,
        metricId: metric2Id,
        factValue: 120,
        period,
      })
      .expect(201);

    // Total expected KPI: 0.48 + 0.4 = 0.88 (88%)
  });

  it('6. Verify User Performance and KPI', async () => {
    // Login as user
    const loginRes = await request(app.getHttpServer())
      .post('/auth/login')
      .send({
        email: testEmailUser,
        password: 'UserPass123!',
      });
    userToken = loginRes.body.access_token;

    const perfRes = await request(app.getHttpServer())
      .get('/my-performance')
      .set('Authorization', `Bearer ${userToken}`);

    expect(perfRes.status).toBe(200);
    const monthlyPerf = perfRes.body.performanceByMonth[0];
    expect(monthlyPerf.kpiPercentage).toBe(88);
    expect(monthlyPerf.reviews).toHaveLength(2);
  });

  afterAll(async () => {
    await app.close();
  });
});
