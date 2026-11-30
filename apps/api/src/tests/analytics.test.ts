import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import bcrypt from 'bcryptjs';
import { app } from '../app.js';
import { Admin } from '../models/Admin.js';
import { Order } from '../models/Order.js';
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
