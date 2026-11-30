import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import bcrypt from 'bcryptjs';
import { app } from '../app.js';
import { Admin } from '../models/Admin.js';
import { Meal } from '../models/Meal.js';
import { Order } from '../models/Order.js';
import { Notification } from '../models/Notification.js';

let mongoServer: MongoMemoryServer;
let admin1Token: string;
let admin2Token: string;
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
    // 1. Customer places order with Guest Token 1
    const orderRes = await request(app)
      .post('/api/orders')
      .set('x-guest-token', guestToken1)
      .send({
        customer: { name: 'Ahmad Guest', phone: '0599123456' },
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
      .set('x-guest-token', guestToken1)
      .set('Idempotency-Key', idempotencyKey)
      .send({
        customer: { name: 'Khaled', phone: '0599112233' },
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
      .set('x-guest-token', guestToken1)
      .set('Idempotency-Key', idempotencyKey)
      .send({
        customer: { name: 'Khaled', phone: '0599112233' },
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

  it('triggers customer notifications on order status transitions and isolates guest access', async () => {
    // 1. Customer 1 places order
    const orderRes = await request(app)
      .post('/api/orders')
      .set('x-guest-token', guestToken1)
      .send({
        customer: { name: 'Sami', phone: '0599778899' },
        items: [{ mealId, quantity: 1, reviewedPrice: 30.0 }]
      });
    const orderNumber = orderRes.body.orderNumber;

    // Initially customer has 0 status notifications
    const custNotifInitial = await request(app)
      .get('/api/customer/notifications')
      .set('x-guest-token', guestToken1);
    expect(custNotifInitial.body.notifications).toHaveLength(0);

    // 2. Admin advances status: NEW -> PREPARING
    const prepRes = await request(app)
      .patch(`/api/admin/orders/${orderNumber}/status`)
      .set('Authorization', `Bearer ${admin1Token}`)
      .send({ status: 'PREPARING', expectedStatus: 'NEW' });
    expect(prepRes.status).toBe(200);

    // Customer 1 now has 1 notification (PREPARING)
    const custNotif1 = await request(app)
      .get('/api/customer/notifications')
      .set('x-guest-token', guestToken1);
    expect(custNotif1.body.notifications).toHaveLength(1);
    expect(custNotif1.body.notifications[0].targetStatus).toBe('PREPARING');
    expect(custNotif1.body.unreadCount).toBe(1);

    // 3. Customer 1 marks it as read
    const custNotifId = custNotif1.body.notifications[0]._id;
    await request(app)
      .patch(`/api/customer/notifications/${custNotifId}/read`)
      .set('x-guest-token', guestToken1);

    const custNotif1Read = await request(app)
      .get('/api/customer/notifications-unread-count')
      .set('x-guest-token', guestToken1);
    // (Check via /api/customer/notifications/unread-count)
    const countCheck = await request(app)
      .get('/api/customer/notifications/unread-count')
      .set('x-guest-token', guestToken1);
    expect(countCheck.body.unreadCount).toBe(0);

    // 4. Admin advances status: PREPARING -> READY
    await request(app)
      .patch(`/api/admin/orders/${orderNumber}/status`)
      .set('Authorization', `Bearer ${admin1Token}`)
      .send({ status: 'READY', expectedStatus: 'PREPARING' });

    // Customer 1 now has 2 notifications, unreadCount = 1
    const custNotif2 = await request(app)
      .get('/api/customer/notifications')
      .set('x-guest-token', guestToken1);
    expect(custNotif2.body.notifications).toHaveLength(2);
    expect(custNotif2.body.unreadCount).toBe(1);

    // 5. GUEST ISOLATION SECURITY CHECK: Customer 2 cannot see Customer 1's notifications!
    const cust2Notifs = await request(app)
      .get('/api/customer/notifications')
      .set('x-guest-token', guestToken2);
    expect(cust2Notifs.body.notifications).toHaveLength(0);
    expect(cust2Notifs.body.unreadCount).toBe(0);

    // Customer 2 cannot view Customer 1's protected order details!
    const cust2OrderAttempt = await request(app)
      .get(`/api/customer/orders/${orderNumber}`)
      .set('x-guest-token', guestToken2);
    expect(cust2OrderAttempt.status).toBe(403);

    // Customer 1 CAN view their own protected order details!
    const cust1OrderView = await request(app)
      .get(`/api/customer/orders/${orderNumber}`)
      .set('x-guest-token', guestToken1);
    expect(cust1OrderView.status).toBe(200);
    expect(cust1OrderView.body.order.orderNumber).toBe(orderNumber);
    expect(cust1OrderView.body.order.status).toBe('READY');
  });

  it('marks all notifications read up to before date', async () => {
    // Customer places order
    await request(app)
      .post('/api/orders')
      .set('x-guest-token', guestToken1)
      .send({
        customer: { name: 'Huda', phone: '0599000111' },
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
