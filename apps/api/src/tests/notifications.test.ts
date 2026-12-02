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
import { Notification } from '../models/Notification.js';

let mongoServer: MongoMemoryServer;
let admin1Token: string;
let admin2Token: string;
let customer1Token: string;
let customer2Token: string;
let mealId: string;

const guestToken1 = 'test-guest-token-111111111111111111111111';
const guestToken2 = 'test-guest-token-222222222222222222222222';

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
  await Notification.deleteMany({});

  const salt = await bcrypt.genSalt(10);
  const passwordHash = await bcrypt.hash('password123!', salt);

  // Create 2 separate admin accounts
  await Admin.create({
    email: 'admin1@mealorders.com',
    passwordHash
  });
  await Admin.create({
    email: 'admin2@mealorders.com',
    passwordHash
  });

  const login1 = await request(app)
    .post('/api/admin/auth/login')
    .send({ email: 'admin1@mealorders.com', password: 'password123!' });
  admin1Token = login1.body.token;

  const login2 = await request(app)
    .post('/api/admin/auth/login')
    .send({ email: 'admin2@mealorders.com', password: 'password123!' });
  admin2Token = login2.body.token;

  const cust1Reg = await request(app)
    .post('/api/customer/auth/register')
    .set('X-Forwarded-For', '10.3.0.1')
    .send({
      email: 'cust1@example.com',
      username: 'Ahmad Customer',
      phone: '0599123456',
      password: 'Password123!'
    });
  customer1Token = cust1Reg.body.token;

  const cust2Reg = await request(app)
    .post('/api/customer/auth/register')
    .set('X-Forwarded-For', '10.3.0.2')
    .send({
      email: 'cust2@example.com',
      username: 'Other Customer',
      phone: '0599123999',
      password: 'Password123!'
    });
  customer2Token = cust2Reg.body.token;

  // Create an available meal
  const meal = await Meal.create({
    name: { en: 'Shawarma Meal', ar: 'وجبة شاورما' },
    description: { en: 'Delicious chicken shawarma', ar: 'شاورما دجاج لذيذة' },
    price: 30.0,
    priceInCents: 3000,
    isAvailable: true,
    image: 'uploads/demo-shawarma.jpg'
  });
  mealId = meal._id.toString();
});

describe('In-App Notifications: End-to-End Workflow & Security', () => {
  it('creates an admin notification when order is placed, and handles independent admin read states', async () => {
    // 1. Authenticated customer places order
    const orderRes = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({
        items: [{ mealId, quantity: 2, reviewedPrice: 30.0 }]
      });

    expect(orderRes.status).toBe(201);
    const orderNumber = orderRes.body.orderNumber;

    // 2. Both Admin 1 and Admin 2 see unreadCount = 1
    const count1Res = await request(app)
      .get('/api/admin/notifications/unread-count')
      .set('Authorization', `Bearer ${admin1Token}`);
    expect(count1Res.status).toBe(200);
    expect(count1Res.body.unreadCount).toBe(1);

    const count2Res = await request(app)
      .get('/api/admin/notifications/unread-count')
      .set('Authorization', `Bearer ${admin2Token}`);
    expect(count2Res.status).toBe(200);
    expect(count2Res.body.unreadCount).toBe(1);

    // 3. Admin 1 fetches notifications: isRead is false
    const list1Res = await request(app)
      .get('/api/admin/notifications')
      .set('Authorization', `Bearer ${admin1Token}`);
    expect(list1Res.status).toBe(200);
    expect(list1Res.body.notifications).toHaveLength(1);
    expect(list1Res.body.notifications[0].orderNumber).toBe(orderNumber);
    expect(list1Res.body.notifications[0].isRead).toBe(false);

    const notifId = list1Res.body.notifications[0]._id;

    // 4. Admin 1 marks notification as read
    const markReadRes = await request(app)
      .patch(`/api/admin/notifications/${notifId}/read`)
      .set('Authorization', `Bearer ${admin1Token}`);
    expect(markReadRes.status).toBe(200);

    // 5. Admin 1 unread count is now 0, and notification isRead is true
    const updatedCount1 = await request(app)
      .get('/api/admin/notifications/unread-count')
      .set('Authorization', `Bearer ${admin1Token}`);
    expect(updatedCount1.body.unreadCount).toBe(0);

    // 6. INDEPENDENT ADMIN STATE: Admin 2 unread count is STILL 1, and isRead is STILL false for Admin 2!
    const updatedCount2 = await request(app)
      .get('/api/admin/notifications/unread-count')
      .set('Authorization', `Bearer ${admin2Token}`);
    expect(updatedCount2.body.unreadCount).toBe(1);

    const list2Res = await request(app)
      .get('/api/admin/notifications')
      .set('Authorization', `Bearer ${admin2Token}`);
    expect(list2Res.body.notifications[0].isRead).toBe(false);
  });

  it('guarantees notification deduplication on order idempotency retries', async () => {
    const idempotencyKey = 'idem-notif-unique-key-123';

    // First submit
    const res1 = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${customer1Token}`)
      .set('Idempotency-Key', idempotencyKey)
      .send({
        items: [{ mealId, quantity: 1, reviewedPrice: 30.0 }]
      });
    expect(res1.status).toBe(201);

    // Admin 1 marks notification read
    const listRes = await request(app)
      .get('/api/admin/notifications')
      .set('Authorization', `Bearer ${admin1Token}`);
    const notifId = listRes.body.notifications[0]._id;
    await request(app)
      .patch(`/api/admin/notifications/${notifId}/read`)
      .set('Authorization', `Bearer ${admin1Token}`);

    // Retry same order submit (idempotent duplicate)
    const res2 = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${customer1Token}`)
      .set('Idempotency-Key', idempotencyKey)
      .send({
        items: [{ mealId, quantity: 1, reviewedPrice: 30.0 }]
      });
    expect(res2.status).toBe(200);
    expect(res2.body.isDuplicate).toBe(true);

    // Verify still exactly 1 notification, and it remains marked as read!
    const listAfterRetry = await request(app)
      .get('/api/admin/notifications')
      .set('Authorization', `Bearer ${admin1Token}`);
    expect(listAfterRetry.body.notifications).toHaveLength(1);
    expect(listAfterRetry.body.notifications[0].isRead).toBe(true);
  });

  it('does not trigger customer notifications on order status transitions while preserving customer isolation and hiding status', async () => {
    // 1. Customer 1 places order
    const orderRes = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({
        items: [{ mealId, quantity: 1, reviewedPrice: 30.0 }]
      });
    const orderNumber = orderRes.body.orderNumber;
    expect(orderRes.body.status).toBeUndefined();

    // Initially customer has 0 status notifications
    const custNotifInitial = await request(app)
      .get('/api/customer/notifications')
      .set('x-guest-token', guestToken1);
    expect(custNotifInitial.body.notifications).toHaveLength(0);

    // 2. Admin advances status: NEW -> PREPARING -> READY
    const prepRes = await request(app)
      .patch(`/api/admin/orders/${orderNumber}/status`)
      .set('Authorization', `Bearer ${admin1Token}`)
      .send({ status: 'PREPARING', expectedStatus: 'NEW' });
    expect(prepRes.status).toBe(200);
    expect(prepRes.body.order.status).toBe('PREPARING');

    const readyRes = await request(app)
      .patch(`/api/admin/orders/${orderNumber}/status`)
      .set('Authorization', `Bearer ${admin1Token}`)
      .send({ status: 'READY', expectedStatus: 'PREPARING' });
    expect(readyRes.status).toBe(200);
    expect(readyRes.body.order.status).toBe('READY');

    // Customer 1 receives NO status-change notifications
    const custNotifAfter = await request(app)
      .get('/api/customer/notifications')
      .set('x-guest-token', guestToken1);
    expect(custNotifAfter.body.notifications).toHaveLength(0);
    expect(custNotifAfter.body.unreadCount).toBe(0);

    const countCheck = await request(app)
      .get('/api/customer/notifications/unread-count')
      .set('x-guest-token', guestToken1);
    expect(countCheck.body.unreadCount).toBe(0);

    const guestDbNotifs = await Notification.find({ recipientType: 'GUEST' });
    expect(guestDbNotifs).toHaveLength(0);

    // 3. CUSTOMER ISOLATION SECURITY CHECK: Customer 2 cannot view Customer 1's order details
    const cust2OrderAttempt = await request(app)
      .get(`/api/customer/orders/${orderNumber}`)
      .set('Authorization', `Bearer ${customer2Token}`);
    expect(cust2OrderAttempt.status).toBe(403);

    // Guest token also cannot view Customer 1's order
    const guestOrderAttempt = await request(app)
      .get(`/api/customer/orders/${orderNumber}`)
      .set('x-guest-token', guestToken2);
    expect(guestOrderAttempt.status).toBe(403);

    // Customer 1 CAN view their own protected order details, without status exposed
    const cust1OrderView = await request(app)
      .get(`/api/customer/orders/${orderNumber}`)
      .set('Authorization', `Bearer ${customer1Token}`);
    expect(cust1OrderView.status).toBe(200);
    expect(cust1OrderView.body.order.orderNumber).toBe(orderNumber);
    expect(cust1OrderView.body.order.status).toBeUndefined();
  });

  it('marks all notifications read up to before date', async () => {
    // Customer places order
    await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({
        items: [{ mealId, quantity: 1, reviewedPrice: 30.0 }]
      });

    const beforeDate = new Date();

    // Mark all read up to beforeDate
    const markAllRes = await request(app)
      .post('/api/admin/notifications/mark-all-read')
      .set('Authorization', `Bearer ${admin1Token}`)
      .send({ before: beforeDate.toISOString() });
    expect(markAllRes.status).toBe(200);

    const countRes = await request(app)
      .get('/api/admin/notifications/unread-count')
      .set('Authorization', `Bearer ${admin1Token}`);
    expect(countRes.body.unreadCount).toBe(0);
  });
});
