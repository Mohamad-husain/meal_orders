import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import bcrypt from 'bcryptjs';
import { app } from '../app.js';
import { Admin } from '../models/Admin.js';
import { Order } from '../models/Order.js';
import { ENV } from '../config/env.js';
import { calculateDateRange, getDateStringInTimezone } from '../utils/dateRange.js';

let mongoServer: MongoMemoryServer;
let adminToken: string;

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  const uri = mongoServer.getUri();
  await mongoose.connect(uri);
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongoServer.stop();
});

beforeEach(async () => {
  await Admin.deleteMany({});
  await Order.deleteMany({});

  const salt = await bcrypt.genSalt(10);
  const passwordHash = await bcrypt.hash('AdminPassword123!', salt);
  await Admin.create({
    email: 'admin@mealorders.com',
    passwordHash
  });

  const loginRes = await request(app)
    .post('/api/admin/auth/login')
    .send({ email: 'admin@mealorders.com', password: 'AdminPassword123!' });
  adminToken = loginRes.body.token;
});

describe('DateRange Utility', () => {
  it('correctly calculates today in Asia/Jerusalem with 24h span', () => {
    const range = calculateDateRange('today', undefined, undefined, 'Asia/Jerusalem');
    expect(range.isSingleDay).toBe(true);
    expect(range.timezone).toBe('Asia/Jerusalem');
    const diffHours = (range.endDate.getTime() - range.startDate.getTime()) / (1000 * 60 * 60);
    expect(diffHours).toBe(24);
  });

  it('correctly handles custom range and single day', () => {
    const range = calculateDateRange('custom', '2026-11-15', '2026-11-15', 'Asia/Jerusalem');
    expect(range.isSingleDay).toBe(true);
    const multiRange = calculateDateRange('custom', '2026-11-15', '2026-11-17', 'Asia/Jerusalem');
    expect(multiRange.isSingleDay).toBe(false);
  });
});

describe('Analytics API: GET /api/admin/analytics/overview', () => {
  it('requires admin authentication', async () => {
    const res = await request(app).get('/api/admin/analytics/overview');
    expect(res.status).toBe(401);
  });

  it('computes metrics, zero-filled hourly volume, and top meals', async () => {
    const now = new Date();
    const todayStr = getDateStringInTimezone(now, 'Asia/Jerusalem');

    // Create 3 orders: 2 completed, 1 new
    await Order.create({
      orderNumber: 'ORD-1001',
      customer: { name: 'Ahmad', phone: '0599111222' },
      items: [
        {
          mealId: new mongoose.Types.ObjectId().toString(),
          name: { en: 'Classic Burger', ar: 'برجر كلاسيك' },
          unitPrice: 25.0,
          unitPriceInCents: 2500,
          quantity: 2,
          subtotal: 50.0,
          subtotalInCents: 5000
        }
      ],
      total: 50.0,
      totalInCents: 5000,
      currency: 'ILS',
      status: 'COMPLETED',
      createdAt: now
    });

    await Order.create({
      orderNumber: 'ORD-1002',
      customer: { name: 'Sarah', phone: '0599333444' },
      items: [
        {
          mealId: new mongoose.Types.ObjectId().toString(),
          name: { en: 'Classic Burger', ar: 'برجر كلاسيك' },
          unitPrice: 25.0,
          unitPriceInCents: 2500,
          quantity: 1,
          subtotal: 25.0,
          subtotalInCents: 2500
        },
        {
          mealId: new mongoose.Types.ObjectId().toString(),
          name: { en: 'Crispy Fries', ar: 'بطاطس مقرمشة' },
          unitPrice: 10.0,
          unitPriceInCents: 1000,
          quantity: 3,
          subtotal: 30.0,
          subtotalInCents: 3000
        }
      ],
      total: 55.0,
      totalInCents: 5500,
      currency: 'ILS',
      status: 'COMPLETED',
      createdAt: now
    });

    await Order.create({
      orderNumber: 'ORD-1003',
      customer: { name: 'Khaled', phone: '0599555666' },
      items: [
        {
          mealId: new mongoose.Types.ObjectId().toString(),
          name: { en: 'Crispy Fries', ar: 'بطاطس مقرمشة' },
          unitPrice: 10.0,
          unitPriceInCents: 1000,
          quantity: 1,
          subtotal: 10.0,
          subtotalInCents: 1000
        }
      ],
      total: 10.0,
      totalInCents: 1000,
      currency: 'ILS',
      status: 'NEW',
      createdAt: now
    });

    const res = await request(app)
      .get('/api/admin/analytics/overview?period=today')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);

    const { metrics, statusBreakdown, orderVolume, topMeals } = res.body;

    // Live new orders
    expect(metrics.newOrdersNow).toBe(1);

    // Period metrics
    expect(metrics.totalOrdersInPeriod).toBe(3);
    expect(metrics.completedOrders).toBe(2);
    expect(metrics.cancelledOrders).toBe(0);

    // Completed value in cents: 5000 + 5500 = 10500 cents (105.00 ILS)
    expect(metrics.completedOrdersValueInCents).toBe(10500);
    expect(metrics.completedOrdersValue).toBe(105.0);

    // Average completed order value: 10500 / 2 = 5250 cents = 52.50 ILS
    expect(metrics.avgCompletedOrderValue).toBe(52.5);

    // Status breakdown
    const completedStat = statusBreakdown.find((s: any) => s.status === 'COMPLETED');
    expect(completedStat?.count).toBe(2);

    // Order volume should be 24 zero-filled hourly slots
    expect(orderVolume).toHaveLength(24);
    const totalVolume = orderVolume.reduce((acc: number, b: any) => acc + b.count, 0);
    expect(totalVolume).toBe(3);

    // Top meals in completed orders:
    // Classic Burger: 2 + 1 = 3
    // Crispy Fries: 3
    expect(topMeals.length).toBeGreaterThanOrEqual(2);
    expect(topMeals[0].totalQuantity).toBe(3);
  });
});

describe('Orders Search and Pagination: GET /api/admin/orders', () => {
  beforeEach(async () => {
    const dummyMealId = new mongoose.Types.ObjectId().toString();
    const dummyItem = {
      mealId: dummyMealId,
      name: { en: 'Meal', ar: 'وجبة' },
      unitPrice: 10.0,
      unitPriceInCents: 1000,
      quantity: 1,
      subtotal: 10.0,
      subtotalInCents: 1000
    };

    // Seed 3 orders
    await Order.create({
      orderNumber: 'ORD-9001',
      customer: { name: 'Zaid Ali', phone: '0599111111' },
      items: [dummyItem],
      total: 20.0,
      totalInCents: 2000,
      currency: 'ILS',
      status: 'NEW'
    });
    await Order.create({
      orderNumber: 'ORD-9002',
      customer: { name: 'Mona Omar', phone: '0599222222' },
      items: [dummyItem],
      total: 35.0,
      totalInCents: 3500,
      currency: 'ILS',
      status: 'PREPARING'
    });
    await Order.create({
      orderNumber: 'ORD-9003',
      customer: { name: 'Tariq Nour', phone: '0599333333' },
      items: [dummyItem],
      total: 50.0,
      totalInCents: 5000,
      currency: 'ILS',
      status: 'READY'
    });
  });

  it('searches by order number or customer name and paginates', async () => {
    // Search by orderNumber
    const res1 = await request(app)
      .get('/api/admin/orders?search=9002')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res1.status).toBe(200);
    expect(res1.body.orders).toHaveLength(1);
    expect(res1.body.orders[0].orderNumber).toBe('ORD-9002');

    // Search by customer name
    const res2 = await request(app)
      .get('/api/admin/orders?search=Zaid')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res2.status).toBe(200);
    expect(res2.body.orders).toHaveLength(1);
    expect(res2.body.orders[0].customer.name).toBe('Zaid Ali');

    // Pagination
    const res3 = await request(app)
      .get('/api/admin/orders?page=1&limit=2')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res3.status).toBe(200);
    expect(res3.body.orders).toHaveLength(2);
    expect(res3.body.total).toBe(3);
    expect(res3.body.totalPages).toBe(2);
    expect(res3.body.page).toBe(1);
  });
});

describe('Fixed Today Summary Cards in Overview Analytics', () => {
  it('returns 0 revenue and 0 orders when there are no orders today', async () => {
    const res = await request(app)
      .get('/api/admin/analytics/overview?period=last30days')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res.body.today).toBeDefined();
    expect(res.body.today.timezone).toBe(ENV.APP_TIMEZONE);
    expect(res.body.today.ordersCount).toBe(0);
    expect(res.body.today.revenue).toBe(0);
    expect(res.body.today.currency).toBe(ENV.CURRENCY);
    expect(res.body.today.revenueByCurrency).toEqual({});
  });

  it('keeps Today metrics fixed across period filters, respects APP_TIMEZONE day boundaries, excludes cancelled from revenue, and separates KWD & EGP totals', async () => {
    const todayRange = calculateDateRange('today', undefined, undefined, ENV.APP_TIMEZONE);
    const startOfToday = todayRange.startDate;
    const startOfTomorrow = todayRange.endDate;

    const beforeToday = new Date(startOfToday.getTime() - 1000); // 1s before today
    const justInsideStart = new Date(startOfToday.getTime()); // exact start of today
    const midToday = new Date(startOfToday.getTime() + 1000 * 60 * 60 * 5);
    const justBeforeTomorrow = new Date(startOfTomorrow.getTime() - 1000); // 1s before tomorrow
    const atTomorrow = new Date(startOfTomorrow.getTime()); // exact start of tomorrow (excluded)

    const dummyMealId = new mongoose.Types.ObjectId().toString();
    const makeItem = (price: number, minor: number) => ({
      mealId: dummyMealId,
      name: { en: 'Dish', ar: 'طبق' },
      unitPrice: price,
      unitPriceInCents: minor,
      quantity: 1,
      subtotalInCents: minor
    });

    // 1. Out-of-bounds: before today (COMPLETED KWD) & at tomorrow (COMPLETED KWD) -> must NOT count in today
    await Order.create({
      orderNumber: 'ORD-BEFORE-TODAY',
      customer: { name: 'Yesterday', phone: '99000001' },
      items: [makeItem(5.0, 5000)],
      total: 5.0,
      totalInCents: 5000,
      currency: 'KWD',
      status: 'COMPLETED',
      createdAt: beforeToday
    });
    await Order.create({
      orderNumber: 'ORD-AT-TOMORROW',
      customer: { name: 'Tomorrow', phone: '99000002' },
      items: [makeItem(7.0, 7000)],
      total: 7.0,
      totalInCents: 7000,
      currency: 'KWD',
      status: 'COMPLETED',
      createdAt: atTomorrow
    });

    // 2. Today COMPLETED KWD orders: 1.250 + 2.505 = 3.755 KWD
    await Order.create({
      orderNumber: 'ORD-TODAY-KWD-1',
      customer: { name: 'Kwd One', phone: '99000003' },
      items: [makeItem(1.25, 1250)],
      total: 1.25,
      totalInCents: 1250,
      currency: 'KWD',
      status: 'COMPLETED',
      createdAt: justInsideStart
    });
    await Order.create({
      orderNumber: 'ORD-TODAY-KWD-2',
      customer: { name: 'Kwd Two', phone: '99000004' },
      items: [makeItem(2.505, 2505)],
      total: 2.505,
      totalInCents: 2505,
      currency: 'KWD',
      status: 'COMPLETED',
      createdAt: midToday
    });

    // 3. Today COMPLETED EGP order: 140.00 EGP (must stay separate from KWD!)
    await Order.create({
      orderNumber: 'ORD-TODAY-EGP-1',
      customer: { name: 'Egp User', phone: '01012345678' },
      items: [makeItem(140.0, 14000)],
      total: 140.0,
      totalInCents: 14000,
      currency: 'EGP',
      status: 'COMPLETED',
      createdAt: midToday
    });

    // 4. Today CANCELLED KWD order: counted in ordersCount, NOT in revenue!
    await Order.create({
      orderNumber: 'ORD-TODAY-CANCELLED',
      customer: { name: 'Cancelled User', phone: '99000005' },
      items: [makeItem(9.999, 9999)],
      total: 9.999,
      totalInCents: 9999,
      currency: 'KWD',
      status: 'CANCELLED',
      createdAt: justBeforeTomorrow
    });

    // 5. Today NEW KWD order: counted in ordersCount, NOT in revenue!
    await Order.create({
      orderNumber: 'ORD-TODAY-NEW',
      customer: { name: 'New User', phone: '99000006' },
      items: [makeItem(4.0, 4000)],
      total: 4.0,
      totalInCents: 4000,
      currency: 'KWD',
      status: 'NEW',
      createdAt: midToday
    });

    const todayStr = getDateStringInTimezone(new Date(), ENV.APP_TIMEZONE);
    const periodsToTest = [
      '/api/admin/analytics/overview?period=today',
      '/api/admin/analytics/overview?period=last7days',
      '/api/admin/analytics/overview?period=last30days',
      `/api/admin/analytics/overview?period=custom&startDate=2026-01-01&endDate=2026-01-05`,
      `/api/admin/analytics/overview?period=custom&startDate=${todayStr}&endDate=${todayStr}`
    ];

    for (const url of periodsToTest) {
      const res = await request(app)
        .get(url)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      // Today metrics stay identical regardless of period filter
      expect(res.body.today.ordersCount).toBe(5); // 2 KWD completed + 1 EGP completed + 1 cancelled + 1 new
      expect(res.body.today.completedOrdersCount).toBe(3);
      expect(res.body.today.revenue).toBe(3.755);
      expect(res.body.today.revenueByCurrency.KWD.total).toBe(3.755);
      expect(res.body.today.revenueByCurrency.KWD.count).toBe(2);
      expect(res.body.today.revenueByCurrency.EGP.total).toBe(140);
      expect(res.body.today.revenueByCurrency.EGP.count).toBe(1);

      // Verify period cards DO change when custom past range (2026-01-01..05) is selected
      if (url.includes('2026-01-01')) {
        expect(res.body.metrics.totalOrdersInPeriod).toBe(0);
        expect(res.body.metrics.completedOrdersValue).toBe(0);
      } else if (url.includes('last7days')) {
        // Includes yesterday's order too (5 today + 1 yesterday = 6; tomorrow is excluded)
        expect(res.body.metrics.totalOrdersInPeriod).toBe(6);
      }
    }
  });
});
