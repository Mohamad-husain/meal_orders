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

let mongoServer: MongoMemoryServer;
let adminToken: string;
let customerToken: string;
let availableMealId: string;
let unavailableMealId: string;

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

  // Seed Admin
  const salt = await bcrypt.genSalt(10);
  const passwordHash = await bcrypt.hash('AdminPassword123!', salt);
  await Admin.create({
    email: 'admin@mealorders.com',
    passwordHash
  });

  // Login as admin to get auth token
  const loginRes = await request(app)
    .post('/api/admin/auth/login')
    .send({ email: 'admin@mealorders.com', password: 'AdminPassword123!' });
  adminToken = loginRes.body.token;

  // Register Customer
  const regRes = await request(app)
    .post('/api/customer/auth/register')
    .set('X-Forwarded-For', '10.1.0.1')
    .send({
      email: 'ahmad@example.com',
      username: 'Ahmad Rami',
      phone: '+972591234567',
      password: 'CustomerPass123!'
    });
  customerToken = regRes.body.token;

  // Seed Available Meal (30.00 ILS)
  const meal1 = await Meal.create({
    name: { en: 'Delicious Burger', ar: 'برغر لذيذ' },
    description: { en: 'Juicy burger', ar: 'برغر عصيري' },
    price: 30.0,
    priceInCents: 3000,
    image: '/uploads/burger.png',
    isAvailable: true
  });
  availableMealId = meal1._id.toString();

  // Seed Unavailable Meal
  const meal2 = await Meal.create({
    name: { en: 'Sold Out Pasta', ar: 'باستا نافدة' },
    description: { en: 'Pasta', ar: 'باستا' },
    price: 40.0,
    priceInCents: 4000,
    image: '/uploads/pasta.png',
    isAvailable: false
  });
  unavailableMealId = meal2._id.toString();
});

describe('API Authorization & Protection', () => {
  it('rejects access to admin endpoints without credentials (401)', async () => {
    const res = await request(app).get('/api/admin/meals');
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('UNAUTHORIZED');
  });

  it('allows access with valid admin authorization bearer token', async () => {
    const res = await request(app)
      .get('/api/admin/meals')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.meals.length).toBe(2);
  });
});

describe('Order Creation & Business Rules', () => {
  it('creates an order successfully with valid items and matching prices', async () => {
    const res = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        items: [
          {
            mealId: availableMealId,
            quantity: 2,
            reviewedPrice: 30.0
          }
        ],
        notes: 'Extra sauce please'
      });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.orderNumber).toBeDefined();
    expect(res.body.total).toBe(60.0);
    expect(res.body.status).toBeUndefined();
  });

  it('rejects order with PRICE_MISMATCH if customer reviewed price differs from DB price', async () => {
    const res = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        items: [
          {
            mealId: availableMealId,
            quantity: 1,
            reviewedPrice: 25.0 // DB price is 30.0
          }
        ]
      });

    expect(res.status).toBe(400);
    expect(res.body.code).toBe('PRICE_MISMATCH');
    expect(res.body.priceMismatches).toBeDefined();
    expect(res.body.priceMismatches[0].currentPrice).toBe(30.0);
  });

  it('rejects order with MEAL_UNAVAILABLE if meal is not available', async () => {
    const res = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        items: [
          {
            mealId: unavailableMealId,
            quantity: 1,
            reviewedPrice: 40.0
          }
        ]
      });

    expect(res.status).toBe(400);
    expect(res.body.code).toBe('MEAL_UNAVAILABLE');
    expect(res.body.unavailableMeals).toBeDefined();
    expect(res.body.unavailableMeals[0].mealId).toBe(unavailableMealId);
  });

  it('handles idempotency: returns existing order on same key & payload, rejects different payload', async () => {
    const idempotencyKey = 'unique-key-12345';
    const payload = {
      items: [
        {
          mealId: availableMealId,
          quantity: 1,
          reviewedPrice: 30.0
        }
      ],
      notes: 'No onions'
    };

    // First request
    const res1 = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${customerToken}`)
      .set('Idempotency-Key', idempotencyKey)
      .send(payload);

    expect(res1.status).toBe(201);
    const orderNum = res1.body.orderNumber;

    // Retry request with same key and same payload
    const res2 = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${customerToken}`)
      .set('Idempotency-Key', idempotencyKey)
      .send(payload);

    expect(res2.status).toBe(200);
    expect(res2.body.orderNumber).toBe(orderNum);
    expect(res2.body.isDuplicate).toBe(true);

    // Reuse same key with different payload
    const res3 = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${customerToken}`)
      .set('Idempotency-Key', idempotencyKey)
      .send({
        ...payload,
        notes: 'Different note'
      });

    expect(res3.status).toBe(409);
    expect(res3.body.code).toBe('IDEMPOTENCY_CONFLICT');
  });
});

describe('Order Status Transitions & Concurrency', () => {
  it('allows valid state transitions: NEW -> PREPARING -> READY -> COMPLETED', async () => {
    // Create order
    const order = await Order.create({
      orderNumber: 'MO-TEST-001',
      customer: { name: 'Ahmad', phone: '0599000000' },
      items: [
        {
          mealId: availableMealId,
          name: { en: 'Burger' },
          unitPrice: 30,
          unitPriceInCents: 3000,
          quantity: 1,
          subtotalInCents: 3000
        }
      ],
      total: 30,
      totalInCents: 3000,
      status: 'NEW'
    });

    // NEW -> PREPARING
    const res1 = await request(app)
      .patch(`/api/admin/orders/${order._id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'PREPARING' });
    expect(res1.status).toBe(200);
    expect(res1.body.order.status).toBe('PREPARING');

    // PREPARING -> READY
    const res2 = await request(app)
      .patch(`/api/admin/orders/${order._id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'READY' });
    expect(res2.status).toBe(200);
    expect(res2.body.order.status).toBe('READY');

    // READY -> COMPLETED
    const res3 = await request(app)
      .patch(`/api/admin/orders/${order._id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'COMPLETED' });
    expect(res3.status).toBe(200);
    expect(res3.body.order.status).toBe('COMPLETED');
  });

  it('rejects invalid status transitions (e.g. COMPLETED -> NEW)', async () => {
    const order = await Order.create({
      orderNumber: 'MO-TEST-002',
      customer: { name: 'Ahmad', phone: '0599000000' },
      items: [
        {
          mealId: availableMealId,
          name: { en: 'Burger' },
          unitPrice: 30,
          unitPriceInCents: 3000,
          quantity: 1,
          subtotalInCents: 3000
        }
      ],
      total: 30,
      totalInCents: 3000,
      status: 'COMPLETED'
    });

    const res = await request(app)
      .patch(`/api/admin/orders/${order._id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'NEW' });

    expect(res.status).toBe(400);
    expect(res.body.code).toBe('INVALID_STATUS_TRANSITION');
  });

  it('detects concurrency conflict when expectedStatus does not match DB status', async () => {
    const order = await Order.create({
      orderNumber: 'MO-TEST-003',
      customer: { name: 'Ahmad', phone: '0599000000' },
      items: [
        {
          mealId: availableMealId,
          name: { en: 'Burger' },
          unitPrice: 30,
          unitPriceInCents: 3000,
          quantity: 1,
          subtotalInCents: 3000
        }
      ],
      total: 30,
      totalInCents: 3000,
      status: 'PREPARING'
    });

    // Admin sends update expecting 'NEW', but order was already 'PREPARING'
    const res = await request(app)
      .patch(`/api/admin/orders/${order._id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'CANCELLED', expectedStatus: 'NEW' });

    expect(res.status).toBe(409);
    expect(res.body.code).toBe('ORDER_STATUS_CONFLICT');
    expect(res.body.currentStatus).toBe('PREPARING');
  });
});
