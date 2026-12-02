import { describe, it, expect, beforeAll, afterAll } from 'vitest';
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

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  const uri = mongoServer.getUri();
  await mongoose.connect(uri);

  // Seed Admin
  const salt = await bcrypt.genSalt(10);
  const passwordHash = await bcrypt.hash('Secret123!', salt);
  await Admin.create({
    email: 'admin@restaurant.com',
    passwordHash
  });

  // Seed Customer
  await Customer.deleteMany({});
  const custReg = await request(app)
    .post('/api/customer/auth/register')
    .set('X-Forwarded-For', '10.2.0.1')
    .send({
      email: 'sarah@example.com',
      username: 'Sarah Khalil',
      phone: '+970599887766',
      password: 'CustomerSecret123!'
    });
  customerToken = custReg.body.token;
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongoServer.stop();
});

describe('Full End-to-End Meal Orders Journey', () => {
  let createdMealId: string;
  let createdOrderNumber: string;
  let orderDatabaseId: string;

  it('Step 1: Admin logs in successfully and receives auth token and cookie', async () => {
    const res = await request(app)
      .post('/api/admin/auth/login')
      .send({
        email: 'admin@restaurant.com',
        password: 'Secret123!'
      });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.admin.email).toBe('admin@restaurant.com');
    expect(res.body.token).toBeDefined();

    adminToken = res.body.token;

    // Verify session via me endpoint
    const meRes = await request(app)
      .get('/api/admin/auth/me')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(meRes.status).toBe(200);
    expect(meRes.body.admin.email).toBe('admin@restaurant.com');
  });

  it('Step 2: Admin creates a meal with EN & AR names, price, and image', async () => {
    // We send multipart or JSON with image path
    const res = await request(app)
      .post('/api/admin/meals')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        nameEn: 'Supreme Zinger Burger',
        nameAr: 'برغر زنجر سوبريم',
        descEn: 'Spicy crispy chicken breast with cheese and lettuce',
        descAr: 'صدر دجاج مقرمش حار مع الجبنة والخس',
        price: '48.50',
        image: '/uploads/supreme-zinger.png',
        isAvailable: true
      });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.meal.name.en).toBe('Supreme Zinger Burger');
    expect(res.body.meal.name.ar).toBe('برغر زنجر سوبريم');
    expect(res.body.meal.price).toBe(48.5);
    expect(res.body.meal.priceInCents).toBe(48500);
    expect(res.body.meal.currency).toBe('KWD');
    expect(res.body.meal.isAvailable).toBe(true);

    createdMealId = res.body.meal._id;
  });

  it('Step 3: Customer retrieves available meals and finds the newly added meal', async () => {
    const res = await request(app).get('/api/meals');

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(Array.isArray(res.body.meals)).toBe(true);

    const found = res.body.meals.find((m: any) => m._id === createdMealId);
    expect(found).toBeDefined();
    expect(found.name.en).toBe('Supreme Zinger Burger');
    expect(found.imageUrl).toBeDefined();
  });

  it('Step 4: Authenticated customer places order without customer form, server derives identity and saves order', async () => {
    const idempotencyKey = 'CLIENT-IDEM-001';
    const res = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${customerToken}`)
      .set('Idempotency-Key', idempotencyKey)
      .send({
        items: [
          {
            mealId: createdMealId,
            quantity: 2,
            reviewedPrice: 48.5
          }
        ],
        notes: 'Extra spicy please, pickup in 20 mins'
      });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.orderNumber).toMatch(/^MO-\d+-\d+$/);
    expect(res.body.total).toBe(97.0); // 48.50 * 2 = 97.00
    expect(res.body.status).toBeUndefined();

    createdOrderNumber = res.body.orderNumber;
  });

  it('Step 5: Admin fetches orders list and sees the new order with NEW status', async () => {
    const res = await request(app)
      .get('/api/admin/orders')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);

    const foundOrder = res.body.orders.find((o: any) => o.orderNumber === createdOrderNumber);
    expect(foundOrder).toBeDefined();
    expect(foundOrder.customer.name).toBe('Sarah Khalil');
    expect(foundOrder.customer.phone).toBe('+970599887766');
    expect(foundOrder.status).toBe('NEW');
    expect(foundOrder.total).toBe(97.0);

    orderDatabaseId = foundOrder._id;
  });

  it('Step 6: Admin opens order details and verifies item snapshot and pricing', async () => {
    const res = await request(app)
      .get(`/api/admin/orders/${orderDatabaseId}`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.order.items.length).toBe(1);
    expect(res.body.order.items[0].name.en).toBe('Supreme Zinger Burger');
    expect(res.body.order.items[0].name.ar).toBe('برغر زنجر سوبريم');
    expect(res.body.order.items[0].unitPrice).toBe(48.5);
    expect(res.body.order.items[0].quantity).toBe(2);
    expect(res.body.order.notes).toBe('Extra spicy please, pickup in 20 mins');
  });

  it('Step 7: Admin advances order lifecycle: NEW -> PREPARING -> READY -> COMPLETED', async () => {
    // 1. Advance to PREPARING
    const res1 = await request(app)
      .patch(`/api/admin/orders/${orderDatabaseId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'PREPARING', expectedStatus: 'NEW' });

    expect(res1.status).toBe(200);
    expect(res1.body.order.status).toBe('PREPARING');

    // 2. Advance to READY
    const res2 = await request(app)
      .patch(`/api/admin/orders/${orderDatabaseId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'READY', expectedStatus: 'PREPARING' });

    expect(res2.status).toBe(200);
    expect(res2.body.order.status).toBe('READY');

    // 3. Advance to COMPLETED
    const res3 = await request(app)
      .patch(`/api/admin/orders/${orderDatabaseId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'COMPLETED', expectedStatus: 'READY' });

    expect(res3.status).toBe(200);
    expect(res3.body.order.status).toBe('COMPLETED');
  });

  it('Step 8: Prevents further transitions once order is COMPLETED', async () => {
    const res = await request(app)
      .patch(`/api/admin/orders/${orderDatabaseId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'NEW' });

    expect(res.status).toBe(400);
    expect(res.body.code).toBe('INVALID_STATUS_TRANSITION');
  });

  it('Step 9: Preserves historical order item prices even if admin updates meal price later', async () => {
    // Admin updates Supreme Zinger Burger price to 55.00 ILS
    await request(app)
      .patch(`/api/admin/meals/${createdMealId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ price: '55.00' });

    // Fetch the past order details
    const res = await request(app)
      .get(`/api/admin/orders/${orderDatabaseId}`)
      .set('Authorization', `Bearer ${adminToken}`);

    // Past order price snapshot remains 48.50 ILS
    expect(res.body.order.items[0].unitPrice).toBe(48.5);
    expect(res.body.order.total).toBe(97.0);
  });
});
