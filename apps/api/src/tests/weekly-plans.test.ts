import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import bcrypt from 'bcryptjs';
import { app } from '../app.js';
import { Admin } from '../models/Admin.js';
import { Customer } from '../models/Customer.js';
import { Meal } from '../models/Meal.js';
import { Order } from '../models/Order.js';
import { WeeklyPlan } from '../models/WeeklyPlan.js';
import { Notification } from '../models/Notification.js';
import { getJerusalemTodayDateString } from '../utils/dateUtils.js';

let mongoServer: MongoMemoryServer;
let adminToken: string;
let customerToken: string;
let meal1Id: string;
let meal2Id: string;

// Helper to get future date string
function getFutureDate(daysAhead: number): string {
  const todayStr = getJerusalemTodayDateString();
  const d = new Date(`${todayStr}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + daysAhead);
  return d.toISOString().slice(0, 10);
}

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
  await Customer.deleteMany({});
  await Meal.deleteMany({});
  await Order.deleteMany({});
  await WeeklyPlan.deleteMany({});
  await Notification.deleteMany({});

  const salt = await bcrypt.genSalt(10);
  const passwordHash = await bcrypt.hash('password123!', salt);

  await Admin.create({
    email: 'admin@mealorders.com',
    passwordHash
  });

  const login = await request(app)
    .post('/api/admin/auth/login')
    .send({ email: 'admin@mealorders.com', password: 'password123!' });
  adminToken = login.body.token;

  const custReg = await request(app)
    .post('/api/customer/auth/register')
    .set('X-Forwarded-For', '10.4.0.1')
    .send({
      email: 'ahmed@example.com',
      username: 'Ahmed Mostafa',
      phone: '01012345678',
      password: 'Password123!'
    });
  customerToken = custReg.body.token;

  const meal1 = await Meal.create({
    name: { en: 'Koshary', ar: 'كشري مصري' },
    description: { en: 'Authentic Egyptian Koshary', ar: 'كشري مصري أصيل' },
    price: 45.0,
    priceInCents: 45000,
    currency: 'KWD',
    isAvailable: true,
    image: 'uploads/demo-koshary.jpg'
  });
  meal1Id = meal1._id.toString();

  const meal2 = await Meal.create({
    name: { en: 'Hawawshi', ar: 'حواوشي' },
    description: { en: 'Crispy spiced beef', ar: 'حواوشي مقرمش' },
    price: 60.0,
    priceInCents: 60000,
    currency: 'KWD',
    isAvailable: true,
    image: 'uploads/demo-hawawshi.jpg'
  });
  meal2Id = meal2._id.toString();
});

describe('Weekly Order Plans API', () => {
  it('creates a 3-day weekly plan and generates linked orders and 1 admin notification', async () => {
    const day1 = getFutureDate(1);
    const day2 = getFutureDate(3);
    const day3 = getFutureDate(5);
    const startDate = day1;
    const endDate = getFutureDate(6);

    const payload = {
      customer: { name: 'Ahmed Mostafa', phone: '01012345678' },
      startDate,
      endDate,
      days: [
        {
          pickupDate: day1,
          items: [{ mealId: meal1Id, quantity: 2, reviewedPrice: 45.0 }]
        },
        {
          pickupDate: day2,
          items: [{ mealId: meal2Id, quantity: 1, reviewedPrice: 60.0 }]
        },
        {
          pickupDate: day3,
          items: [
            { mealId: meal1Id, quantity: 1, reviewedPrice: 45.0 },
            { mealId: meal2Id, quantity: 1, reviewedPrice: 60.0 }
          ]
        }
      ]
    };

    const res = await request(app)
      .post('/api/plans')
      .set('Authorization', `Bearer ${customerToken}`)
      .send(payload);

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.plan).toBeDefined();
    expect(res.body.plan.planNumber).toMatch(/^PLN-/);
    expect(res.body.plan.currency).toBe('KWD');
    // Day 1: 2 * 45 = 90. Day 2: 1 * 60 = 60. Day 3: 45 + 60 = 105. Total = 255 KWD
    expect(res.body.plan.total).toBe(255);
    expect(res.body.plan.days.length).toBe(3);

    // Verify daily orders (status hidden from customer response)
    expect(res.body.orders.length).toBe(3);
    expect(res.body.plan.status).toBeUndefined();
    for (const order of res.body.orders) {
      expect(order.isScheduled).toBe(true);
      expect(order.currency).toBe('KWD');
      expect(order.status).toBeUndefined();
      expect(order.planNumber).toBe(res.body.plan.planNumber);
      expect(order.planId).toBe(res.body.plan._id);
    }

    // Verify 1 admin notification with NEW_PLAN
    const adminNotifs = await Notification.find({ recipientType: 'ADMIN' });
    expect(adminNotifs.length).toBe(1);
    expect(adminNotifs[0].type).toBe('NEW_PLAN');
    expect(adminNotifs[0].daysCount).toBe(3);
    expect(adminNotifs[0].planNumber).toBe(res.body.plan.planNumber);
  });

  it('rejects past pickup dates with PAST_DATE_NOT_ALLOWED', async () => {
    const payload = {
      customer: { name: 'Ahmed', phone: '01012345678' },
      startDate: '2020-01-01',
      endDate: '2020-01-07',
      days: [
        {
          pickupDate: '2020-01-02',
          items: [{ mealId: meal1Id, quantity: 1, reviewedPrice: 45.0 }]
        }
      ]
    };

    const res = await request(app)
      .post('/api/plans')
      .set('Authorization', `Bearer ${customerToken}`)
      .send(payload);

    expect(res.status).toBe(400);
    expect(res.body.code).toBe('PAST_DATE_NOT_ALLOWED');
    expect(res.body.pickupDate).toBe('2020-01-02');
  });

  it('rejects duplicate pickup dates within the plan', async () => {
    const day = getFutureDate(2);
    const payload = {
      customer: { name: 'Ahmed', phone: '01012345678' },
      startDate: day,
      endDate: getFutureDate(5),
      days: [
        {
          pickupDate: day,
          items: [{ mealId: meal1Id, quantity: 1, reviewedPrice: 45.0 }]
        },
        {
          pickupDate: day,
          items: [{ mealId: meal2Id, quantity: 1, reviewedPrice: 60.0 }]
        }
      ]
    };

    const res = await request(app)
      .post('/api/plans')
      .set('Authorization', `Bearer ${customerToken}`)
      .send(payload);

    expect(res.status).toBe(400);
    expect(res.body.code).toBe('DUPLICATE_PICKUP_DATE');
  });

  it('rejects price mismatch with PRICE_MISMATCH specifying the affected day and dish', async () => {
    const day = getFutureDate(2);
    const payload = {
      customer: { name: 'Ahmed', phone: '01012345678' },
      startDate: day,
      endDate: getFutureDate(5),
      days: [
        {
          pickupDate: day,
          items: [{ mealId: meal1Id, quantity: 1, reviewedPrice: 35.0 }] // DB is 45.0
        }
      ]
    };

    const res = await request(app)
      .post('/api/plans')
      .set('Authorization', `Bearer ${customerToken}`)
      .send(payload);

    expect(res.status).toBe(400);
    expect(res.body.code).toBe('PRICE_MISMATCH');
    expect(res.body.pickupDate).toBe(day);
    expect(res.body.currentPrice).toBe(45);
  });

  it('rejects unavailable meals with MEAL_UNAVAILABLE specifying the affected day', async () => {
    await Meal.updateOne({ _id: meal2Id }, { isAvailable: false });

    const day = getFutureDate(2);
    const payload = {
      customer: { name: 'Ahmed', phone: '01012345678' },
      startDate: day,
      endDate: getFutureDate(5),
      days: [
        {
          pickupDate: day,
          items: [{ mealId: meal2Id, quantity: 1, reviewedPrice: 60.0 }]
        }
      ]
    };

    const res = await request(app)
      .post('/api/plans')
      .set('Authorization', `Bearer ${customerToken}`)
      .send(payload);

    expect(res.status).toBe(400);
    expect(res.body.code).toBe('MEAL_UNAVAILABLE');
    expect(res.body.pickupDate).toBe(day);
  });

  it('enforces idempotency on plan creation with Idempotency-Key', async () => {
    const day = getFutureDate(2);
    const payload = {
      customer: { name: 'Ahmed', phone: '01012345678' },
      startDate: day,
      endDate: getFutureDate(5),
      days: [
        {
          pickupDate: day,
          items: [{ mealId: meal1Id, quantity: 1, reviewedPrice: 45.0 }]
        }
      ]
    };

    const key = 'weekly-idem-test-111';

    // 1st request
    const res1 = await request(app)
      .post('/api/plans')
      .set('Authorization', `Bearer ${customerToken}`)
      .set('Idempotency-Key', key)
      .send(payload);

    expect(res1.status).toBe(201);
    const planId = res1.body.plan._id;

    // 2nd request with same key and payload
    const res2 = await request(app)
      .post('/api/plans')
      .set('Authorization', `Bearer ${customerToken}`)
      .set('Idempotency-Key', key)
      .send(payload);

    expect(res2.status).toBe(200);
    expect(res2.body.idempotentReplay).toBe(true);
    expect(res2.body.plan._id).toBe(planId);

    // Verify still only 1 plan, 1 order, and 1 notification in DB
    expect(await WeeklyPlan.countDocuments()).toBe(1);
    expect(await Order.countDocuments()).toBe(1);
    expect(await Notification.countDocuments()).toBe(1);
  });

  it('updates a scheduled day order status in admin/DB without sending customer notifications', async () => {
    const day1 = getFutureDate(1);
    const day2 = getFutureDate(2);

    const planRes = await request(app)
      .post('/api/plans')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        customer: { name: 'Ahmed', phone: '01012345678' },
        startDate: day1,
        endDate: getFutureDate(5),
        days: [
          { pickupDate: day1, items: [{ mealId: meal1Id, quantity: 1, reviewedPrice: 45.0 }] },
          { pickupDate: day2, items: [{ mealId: meal2Id, quantity: 1, reviewedPrice: 60.0 }] }
        ]
      });

    const day1Order = planRes.body.orders[0];

    // Admin updates Day 1 order to PREPARING
    const updateRes = await request(app)
      .patch(`/api/admin/orders/${day1Order._id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'PREPARING' });

    expect(updateRes.status).toBe(200);
    expect(updateRes.body.order.status).toBe('PREPARING');

    // Verify NO customer status-change notification is created
    const customerNotifs = await Notification.find({ recipientType: 'GUEST' });
    expect(customerNotifs.length).toBe(0);

    // Verify WeeklyPlan day status is synchronized internally for admin
    const updatedPlan = await WeeklyPlan.findById(planRes.body.plan._id);
    const updatedDay1 = updatedPlan?.days.find((d) => d.pickupDate === day1);
    expect(updatedDay1?.status).toBe('PREPARING');
  });

  it('filters admin orders by scheduled type and pickupDate', async () => {
    const day = getFutureDate(1);
    await request(app)
      .post('/api/plans')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        customer: { name: 'Ahmed', phone: '01012345678' },
        startDate: day,
        endDate: getFutureDate(5),
        days: [{ pickupDate: day, items: [{ mealId: meal1Id, quantity: 1, reviewedPrice: 45.0 }] }]
      });

    // Also create 1 instant order
    await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        customer: { name: 'Instant Customer', phone: '01099999999' },
        items: [{ mealId: meal1Id, quantity: 1, reviewedPrice: 45.0 }]
      });

    // Query type=scheduled
    const schedRes = await request(app)
      .get('/api/admin/orders?type=scheduled')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(schedRes.status).toBe(200);
    expect(schedRes.body.orders.length).toBe(1);
    expect(schedRes.body.orders[0].isScheduled).toBe(true);

    // Query type=instant
    const instantRes = await request(app)
      .get('/api/admin/orders?type=instant')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(instantRes.status).toBe(200);
    expect(instantRes.body.orders.length).toBe(1);
    expect(instantRes.body.orders[0].isScheduled).not.toBe(true);
  });
});
