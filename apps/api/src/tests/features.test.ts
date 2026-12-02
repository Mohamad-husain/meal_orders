import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import bcrypt from 'bcryptjs';
import ExcelJS from 'exceljs';
import { app } from '../app.js';
import { Admin } from '../models/Admin.js';
import { Customer } from '../models/Customer.js';
import { Meal } from '../models/Meal.js';
import { Order } from '../models/Order.js';
import { Notification } from '../models/Notification.js';
import { getDateStringInTimezone, parseDateInTimezone } from '../utils/dateRange.js';

let mongoServer: MongoMemoryServer;
let adminToken: string;
let mealId: string;
let ipCounter = 1;

function nextTestIp(): string {
  ipCounter += 1;
  return `10.0.${Math.floor(ipCounter / 250)}.${(ipCounter % 250) + 1}`;
}

function binaryParser(res: any, callback: (err: Error | null, data?: Buffer) => void) {
  res.setEncoding('binary');
  let data = '';
  res.on('data', (chunk: string) => {
    data += chunk;
  });
  res.on('end', () => {
    callback(null, Buffer.from(data, 'binary'));
  });
}

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
  await Customer.createIndexes();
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

  const passwordHash = await bcrypt.hash('AdminSecret123!', 10);
  await Admin.create({ email: 'admin@mealorders.com', passwordHash });

  const loginRes = await request(app)
    .post('/api/admin/auth/login')
    .set('X-Forwarded-For', nextTestIp())
    .send({ email: 'admin@mealorders.com', password: 'AdminSecret123!' });
  adminToken = loginRes.body.token;

  const meal = await Meal.create({
    name: { en: 'Grilled Chicken', ar: 'دجاج مشوي' },
    description: { en: 'Served with rice', ar: 'يقدم مع الأرز' },
    price: 50,
    priceInCents: 5000,
    image: '/uploads/chicken.png',
    isAvailable: true
  });
  mealId = meal._id.toString();
});

describe('Feature 1: Customer Auth, Normalization, Isolation & Admin Users', () => {
  it('registers with normalized email/phone, hashes password, and never returns password/hash', async () => {
    const res = await request(app)
      .post('/api/customer/auth/register')
      .set('X-Forwarded-For', nextTestIp())
      .send({
        email: '  Sarah.Ali@Example.COM ',
        username: 'Sarah Ali',
        phone: '059-912-3456',
        password: 'MyPassword123!',
        role: 'admin',
        isActive: false
      });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.token).toBeDefined();
    expect(res.body.customer.email).toBe('sarah.ali@example.com');
    expect(res.body.customer.phone).toBe('0599123456');
    expect(res.body.customer.username).toBe('Sarah Ali');
    expect(res.body.customer.isActive).toBe(true);
    expect(res.body.customer.password).toBeUndefined();
    expect(res.body.customer.passwordHash).toBeUndefined();

    const dbCustomer = await Customer.findById(res.body.customer._id).select('+passwordHash').lean();
    expect(dbCustomer).toBeTruthy();
    expect(dbCustomer?.passwordHash).not.toBe('MyPassword123!');
    expect(await bcrypt.compare('MyPassword123!', dbCustomer!.passwordHash)).toBe(true);
  });

  it('prevents duplicate email/phone including normalized variants and concurrent registrations', async () => {
    const first = await request(app)
      .post('/api/customer/auth/register')
      .set('X-Forwarded-For', nextTestIp())
      .send({
        email: 'user1@example.com',
        username: 'User One',
        phone: '+970 59-111-2233',
        password: 'Password123!'
      });
    expect(first.status).toBe(201);

    // Duplicate email (different casing)
    const dupEmail = await request(app)
      .post('/api/customer/auth/register')
      .set('X-Forwarded-For', nextTestIp())
      .send({
        email: 'USER1@example.com',
        username: 'User Two',
        phone: '0599998888',
        password: 'Password123!'
      });
    expect(dupEmail.status).toBe(409);
    expect(dupEmail.body.code).toBe('EMAIL_EXISTS');

    // Duplicate phone (different formatting)
    const dupPhone = await request(app)
      .post('/api/customer/auth/register')
      .set('X-Forwarded-For', nextTestIp())
      .send({
        email: 'user2@example.com',
        username: 'User Two',
        phone: '00970591112233',
        password: 'Password123!'
      });
    expect(dupPhone.status).toBe(409);
    expect(dupPhone.body.code).toBe('PHONE_EXISTS');

    // Concurrent registration race test
    const [r1, r2] = await Promise.all([
      request(app)
        .post('/api/customer/auth/register')
        .set('X-Forwarded-For', nextTestIp())
        .send({
          email: 'race@example.com',
          username: 'Race A',
          phone: '0598887771',
          password: 'Password123!'
        }),
      request(app)
        .post('/api/customer/auth/register')
        .set('X-Forwarded-For', nextTestIp())
        .send({
          email: 'race@example.com',
          username: 'Race B',
          phone: '0598887772',
          password: 'Password123!'
        })
    ]);

    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([201, 409]);
  });

  it('logs in via email or phone using a unified failure message and enforces logout & role isolation', async () => {
    const reg = await request(app)
      .post('/api/customer/auth/register')
      .set('X-Forwarded-For', nextTestIp())
      .send({
        email: 'khaled@example.com',
        username: 'Khaled',
        phone: '0597776655',
        password: 'SecretPass123!'
      });
    expect(reg.status).toBe(201);

    // Login by email (mixed case)
    const byEmail = await request(app)
      .post('/api/customer/auth/login')
      .set('X-Forwarded-For', nextTestIp())
      .send({ identifier: '  KHALED@example.com ', password: 'SecretPass123!' });
    expect(byEmail.status).toBe(200);
    expect(byEmail.body.token).toBeDefined();
    expect(byEmail.body.customer.passwordHash).toBeUndefined();

    // Login by phone (formatted)
    const byPhone = await request(app)
      .post('/api/customer/auth/login')
      .set('X-Forwarded-For', nextTestIp())
      .send({ identifier: '059-777-6655', password: 'SecretPass123!' });
    expect(byPhone.status).toBe(200);
    expect(byPhone.body.customer.email).toBe('khaled@example.com');

    // Unified failure message for wrong password vs non-existent user
    const wrongPass = await request(app)
      .post('/api/customer/auth/login')
      .set('X-Forwarded-For', nextTestIp())
      .send({ identifier: 'khaled@example.com', password: 'WrongPassword!' });
    const unknownUser = await request(app)
      .post('/api/customer/auth/login')
      .set('X-Forwarded-For', nextTestIp())
      .send({ identifier: 'nobody@example.com', password: 'WrongPassword!' });
    expect(wrongPass.status).toBe(401);
    expect(unknownUser.status).toBe(401);
    expect(wrongPass.body.code).toBe(unknownUser.body.code);
    expect(wrongPass.body.message).toBe(unknownUser.body.message);

    const customerToken = byPhone.body.token;

    // Customer token CANNOT access admin routes
    const adminMealsAttempt = await request(app)
      .get('/api/admin/meals')
      .set('Authorization', `Bearer ${customerToken}`);
    expect(adminMealsAttempt.status).toBe(403);

    const adminUsersAttempt = await request(app)
      .get('/api/admin/users')
      .set('Authorization', `Bearer ${customerToken}`);
    expect(adminUsersAttempt.status).toBe(403);

    const adminExportAttempt = await request(app)
      .get('/api/admin/orders/export')
      .set('Authorization', `Bearer ${customerToken}`);
    expect(adminExportAttempt.status).toBe(403);

    // Logout endpoint succeeds
    const logoutRes = await request(app)
      .post('/api/customer/auth/logout')
      .set('Authorization', `Bearer ${customerToken}`);
    expect(logoutRes.status).toBe(200);
    expect(logoutRes.body.success).toBe(true);
  });

  it('rejects unauthenticated/guest order creation and derives customer identity from DB session with snapshot preservation', async () => {
    const legacyGuestToken = 'legacy-guest-token-1234567890';

    // 1. Legacy order seeded directly in DB (before auth enforcement) with matching phone
    await Order.create({
      orderNumber: 'MO-LEGACY-001',
      customer: { name: 'Legacy Guest', phone: '0595554433' },
      items: [
        {
          mealId: new mongoose.Types.ObjectId(mealId),
          name: { en: 'Grilled Chicken', ar: 'دجاج مشوي' },
          unitPrice: 50,
          unitPriceInCents: 5000,
          quantity: 1,
          subtotalInCents: 5000
        }
      ],
      total: 50,
      totalInCents: 5000,
      currency: 'ILS',
      status: 'NEW',
      guestTokenHash: (await import('../utils/guestToken.js')).hashGuestToken(legacyGuestToken)
    });

    // 2. Direct unauthenticated and guest-only attempts to create orders/plans MUST be rejected
    const unauthOrder = await request(app)
      .post('/api/orders')
      .send({
        customer: { name: 'Hacker', phone: '0590000000' },
        items: [{ mealId, quantity: 1, reviewedPrice: 50 }]
      });
    expect(unauthOrder.status).toBe(401);

    const guestOnlyOrder = await request(app)
      .post('/api/orders')
      .set('x-guest-token', legacyGuestToken)
      .send({
        customer: { name: 'Guest', phone: '0590000000' },
        items: [{ mealId, quantity: 1, reviewedPrice: 50 }]
      });
    expect(guestOnlyOrder.status).toBe(401);

    const unauthPlan = await request(app)
      .post('/api/plans')
      .set('x-guest-token', legacyGuestToken)
      .send({
        startDate: '2099-01-01',
        endDate: '2099-01-02',
        days: [{ pickupDate: '2099-01-01', items: [{ mealId, quantity: 1, reviewedPrice: 50 }] }]
      });
    expect(unauthPlan.status).toBe(401);

    // 3. Customer registers with the same phone number
    const reg = await request(app)
      .post('/api/customer/auth/register')
      .set('X-Forwarded-For', nextTestIp())
      .send({
        email: 'mona@example.com',
        username: 'Mona',
        phone: '0595554433',
        password: 'Password123!'
      });
    expect(reg.status).toBe(201);
    const customerId = reg.body.customer._id;
    const customerToken = reg.body.token;

    // Legacy order is NOT auto-linked
    const myOrdersBefore = await request(app)
      .get('/api/customer/orders')
      .set('Authorization', `Bearer ${customerToken}`);
    expect(myOrdersBefore.status).toBe(200);
    expect(myOrdersBefore.body.orders).toHaveLength(0);

    // 4. Authenticated customer places a new order WITHOUT name/phone form, even with spoofed body fields
    const authOrderRes = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        customerId: new mongoose.Types.ObjectId().toString(),
        customer: { name: 'Spoofed Name', phone: '0590000000' },
        items: [{ mealId, quantity: 2, reviewedPrice: 50 }],
        notes: 'No garlic'
      });
    expect(authOrderRes.status).toBe(201);
    expect(authOrderRes.body.status).toBeUndefined();
    const authOrderNum = authOrderRes.body.orderNumber;

    // Verify order saved DB customer username & phone snapshot, ignoring spoofed payload
    const savedOrder = await Order.findOne({ orderNumber: authOrderNum }).lean();
    expect(savedOrder).toBeTruthy();
    expect(String(savedOrder?.customerId)).toBe(customerId);
    expect(savedOrder?.customer.name).toBe('Mona');
    expect(savedOrder?.customer.phone).toBe('0595554433');

    // Update customer profile later; verify order snapshot remains intact in Dashboard & Excel export
    await Customer.updateOne(
      { _id: customerId },
      { $set: { username: 'Mona Updated', phone: '0599990000' } }
    );
    const adminOrdersCheck = await request(app)
      .get(`/api/admin/orders?search=${authOrderNum}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminOrdersCheck.status).toBe(200);
    expect(adminOrdersCheck.body.orders[0].customer.name).toBe('Mona');
    expect(adminOrdersCheck.body.orders[0].customer.phone).toBe('0595554433');

    const exportSnapshotRes = await request(app)
      .get(`/api/admin/orders/export?period=today&search=${authOrderNum}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .buffer(true)
      .parse(binaryParser);
    expect(exportSnapshotRes.status).toBe(200);
    const wbSnapshot = new ExcelJS.Workbook();
    await wbSnapshot.xlsx.load(exportSnapshotRes.body);
    const snapRow = wbSnapshot.getWorksheet(1)!.getRow(2);
    expect(snapRow.getCell(1).value).toBe(authOrderNum);
    expect(snapRow.getCell(3).value).toBe('Mona');
    expect(snapRow.getCell(4).value).toBe('0595554433');

    // Restore profile for remaining assertions
    await Customer.updateOne(
      { _id: customerId },
      { $set: { username: 'Mona', phone: '0595554433' } }
    );

    // Incomplete customer profile in DB is rejected cleanly
    await Customer.updateOne({ _id: customerId }, { $set: { phone: '' } });
    const incompleteOrderRes = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ items: [{ mealId, quantity: 1, reviewedPrice: 50 }] });
    expect(incompleteOrderRes.status).toBe(400);
    expect(incompleteOrderRes.body.code).toBe('INCOMPLETE_CUSTOMER_PROFILE');
    await Customer.updateOne({ _id: customerId }, { $set: { phone: '0595554433' } });

    // Linked to verified session customerId
    const myOrdersAfter = await request(app)
      .get('/api/customer/orders')
      .set('Authorization', `Bearer ${customerToken}`);
    expect(myOrdersAfter.status).toBe(200);
    expect(myOrdersAfter.body.orders).toHaveLength(1);
    expect(myOrdersAfter.body.orders[0].orderNumber).toBe(authOrderNum);
    expect(myOrdersAfter.body.orders[0].status).toBeUndefined();

    // Legacy guest order still accessible via guest token without status
    const guestView = await request(app)
      .get('/api/customer/orders/MO-LEGACY-001')
      .set('x-guest-token', legacyGuestToken);
    expect(guestView.status).toBe(200);
    expect(guestView.body.order.status).toBeUndefined();

    // 5. Admin lists users, searches, and views user details
    const adminUsersList = await request(app)
      .get('/api/admin/users?search=mona')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminUsersList.status).toBe(200);
    expect(adminUsersList.body.users).toHaveLength(1);
    expect(adminUsersList.body.users[0].ordersCount).toBe(1);
    expect(adminUsersList.body.users[0].passwordHash).toBeUndefined();

    const adminUserDetail = await request(app)
      .get(`/api/admin/users/${customerId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminUserDetail.status).toBe(200);
    expect(adminUserDetail.body.user.passwordHash).toBeUndefined();
    expect(adminUserDetail.body.orders).toHaveLength(1);
    expect(adminUserDetail.body.orders[0].orderNumber).toBe(authOrderNum);

    // 6. Admin disables customer account
    const disableRes = await request(app)
      .patch(`/api/admin/users/${customerId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: false });
    expect(disableRes.status).toBe(200);
    expect(disableRes.body.user.isActive).toBe(false);

    // Disabled customer cannot log in
    const disabledLogin = await request(app)
      .post('/api/customer/auth/login')
      .set('X-Forwarded-For', nextTestIp())
      .send({ identifier: 'mona@example.com', password: 'Password123!' });
    expect(disabledLogin.status).toBe(403);
    expect(disabledLogin.body.code).toBe('ACCOUNT_DISABLED');

    // Disabled customer's EXISTING token is blocked on protected routes
    const meBlocked = await request(app)
      .get('/api/customer/auth/me')
      .set('Authorization', `Bearer ${customerToken}`);
    expect(meBlocked.status).toBe(403);
    expect(meBlocked.body.code).toBe('ACCOUNT_DISABLED');

    const ordersBlocked = await request(app)
      .get('/api/customer/orders')
      .set('Authorization', `Bearer ${customerToken}`);
    expect(ordersBlocked.status).toBe(403);

    const createBlocked = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        items: [{ mealId, quantity: 1, reviewedPrice: 50 }]
      });
    expect(createBlocked.status).toBe(403);

    // Past order is preserved in admin user details
    const detailWhileDisabled = await request(app)
      .get(`/api/admin/users/${customerId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(detailWhileDisabled.status).toBe(200);
    expect(detailWhileDisabled.body.orders).toHaveLength(1);

    // Re-enabling restores access
    const enableRes = await request(app)
      .patch(`/api/admin/users/${customerId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: true });
    expect(enableRes.status).toBe(200);
    expect(enableRes.body.user.isActive).toBe(true);

    const meRestored = await request(app)
      .get('/api/customer/auth/me')
      .set('Authorization', `Bearer ${customerToken}`);
    expect(meRestored.status).toBe(200);
  });
});

describe('Feature 2 & 3: Excel Export & Dashboard-Only Order Status', () => {
  it('exports XLSX across periods, timezone boundaries, multi-page results, text phone & formula safety, and empty periods', async () => {
    const tz = 'Asia/Jerusalem';
    const now = new Date();
    const todayStr = getDateStringInTimezone(now, tz);

    // Seed 12 orders today (more than 1 page of 10), including formula-like name and leading-zero/+ phone
    for (let i = 1; i <= 12; i++) {
      await Order.create({
        orderNumber: `MO-EXP-${String(i).padStart(3, '0')}`,
        customer: {
          name: i === 1 ? '=SUM(A1:A2)' : `Customer ${i}`,
          phone: i === 1 ? '+970591234567' : `05900000${String(i).padStart(2, '0')}`
        },
        items: [
          {
            mealId: new mongoose.Types.ObjectId(),
            name: { en: 'Grilled Chicken', ar: 'دجاج مشوي' },
            unitPrice: 50,
            unitPriceInCents: 5000,
            quantity: 2,
            subtotalInCents: 10000
          }
        ],
        total: 100,
        totalInCents: 10000,
        currency: 'ILS',
        status: i === 1 ? 'READY' : 'NEW',
        createdAt: now
      });
    }

    // Seed an order 10 days ago and an order 25 days ago
    const tenDaysAgo = new Date(now.getTime() - 10 * 24 * 60 * 60 * 1000);
    const twentyFiveDaysAgo = new Date(now.getTime() - 25 * 24 * 60 * 60 * 1000);

    await Order.create({
      orderNumber: 'MO-OLD-10',
      customer: { name: 'Ten Days', phone: '0591010101' },
      items: [{ mealId: new mongoose.Types.ObjectId(), name: { en: 'Soup' }, unitPrice: 20, unitPriceInCents: 2000, quantity: 1, subtotalInCents: 2000 }],
      total: 20,
      totalInCents: 2000,
      currency: 'ILS',
      status: 'COMPLETED',
      createdAt: tenDaysAgo
    });

    await Order.create({
      orderNumber: 'MO-OLD-25',
      customer: { name: 'Twenty Five Days', phone: '0592525252' },
      items: [{ mealId: new mongoose.Types.ObjectId(), name: { en: 'Salad' }, unitPrice: 15, unitPriceInCents: 1500, quantity: 1, subtotalInCents: 1500 }],
      total: 15,
      totalInCents: 1500,
      currency: 'ILS',
      status: 'CANCELLED',
      createdAt: twentyFiveDaysAgo
    });

    // Seed a timezone boundary order: 2026-05-10 22:30:00 UTC is 2026-05-11 01:30:00 in Asia/Jerusalem (UTC+3 DST)
    const boundaryDate = parseDateInTimezone('2026-05-11', tz, 1);
    await Order.create({
      orderNumber: 'MO-TZ-BOUNDARY',
      customer: { name: 'Boundary User', phone: '0593334444' },
      items: [{ mealId: new mongoose.Types.ObjectId(), name: { en: 'Wrap' }, unitPrice: 30, unitPriceInCents: 3000, quantity: 1, subtotalInCents: 3000 }],
      total: 30,
      totalInCents: 3000,
      currency: 'ILS',
      status: 'PREPARING',
      createdAt: boundaryDate
    });

    // 1. Export today -> should contain ALL 12 orders (exceeds page size 10!)
    const todayRes = await request(app)
      .get('/api/admin/orders/export?period=today&locale=en')
      .set('Authorization', `Bearer ${adminToken}`)
      .buffer(true)
      .parse(binaryParser);

    expect(todayRes.status).toBe(200);
    expect(todayRes.headers['content-type']).toContain(
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    expect(todayRes.headers['x-export-count']).toBe('12');

    const wbToday = new ExcelJS.Workbook();
    await wbToday.xlsx.load(todayRes.body);
    const sheetToday = wbToday.getWorksheet(1)!;
    expect(sheetToday.rowCount).toBe(13); // 1 header + 12 data rows

    // Inspect formula-like name and leading-zero/+ phone cell safety
    const rows: any[] = [];
    sheetToday.eachRow((row, rowNum) => {
      if (rowNum > 1) rows.push(row);
    });
    const formulaRow = rows.find((r) => r.getCell(1).value === 'MO-EXP-001');
    expect(formulaRow).toBeDefined();
    expect(formulaRow.getCell(3).value).toBe('=SUM(A1:A2)');
    expect(formulaRow.getCell(3).type).toBe(ExcelJS.ValueType.String);
    expect(formulaRow.getCell(3).formula).toBeUndefined();
    expect(formulaRow.getCell(4).value).toBe('+970591234567');
    expect(formulaRow.getCell(4).type).toBe(ExcelJS.ValueType.String);
    expect(formulaRow.getCell(4).numFmt).toBe('@');
    expect(formulaRow.getCell(8).value).toBe('Ready for Pickup');

    const leadingZeroRow = rows.find((r) => r.getCell(1).value === 'MO-EXP-002');
    expect(leadingZeroRow.getCell(4).value).toBe('0590000002');
    expect(leadingZeroRow.getCell(4).type).toBe(ExcelJS.ValueType.String);

    // 2. Export last7days -> still 12 (excludes 10-day-old and 25-day-old)
    const last7Res = await request(app)
      .get('/api/admin/orders/export?period=last7days')
      .set('Authorization', `Bearer ${adminToken}`)
      .buffer(true)
      .parse(binaryParser);
    expect(last7Res.status).toBe(200);
    expect(last7Res.headers['x-export-count']).toBe('12');

    // 3. Export last30days -> 14 (12 today + 10-day-old + 25-day-old)
    const last30Res = await request(app)
      .get('/api/admin/orders/export?period=last30days')
      .set('Authorization', `Bearer ${adminToken}`)
      .buffer(true)
      .parse(binaryParser);
    expect(last30Res.status).toBe(200);
    expect(last30Res.headers['x-export-count']).toBe('14');

    // 4. Custom range matching timezone boundary date (2026-05-11 to 2026-05-11 in Asia/Jerusalem)
    const customTzRes = await request(app)
      .get(`/api/admin/orders/export?period=custom&startDate=2026-05-11&endDate=2026-05-11&timezone=${encodeURIComponent(tz)}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .buffer(true)
      .parse(binaryParser);
    expect(customTzRes.status).toBe(200);
    expect(customTzRes.headers['x-export-count']).toBe('1');

    const wbBoundary = new ExcelJS.Workbook();
    await wbBoundary.xlsx.load(customTzRes.body);
    expect(wbBoundary.getWorksheet(1)!.getRow(2).getCell(1).value).toBe('MO-TZ-BOUNDARY');

    // 5. Empty period returns 404 NO_ORDERS_FOUND
    const emptyRes = await request(app)
      .get('/api/admin/orders/export?period=custom&startDate=2020-01-01&endDate=2020-01-05')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(emptyRes.status).toBe(404);
    expect(emptyRes.body.code).toBe('NO_ORDERS_FOUND');

    // 6. Custom range today matches todayStr
    const customTodayRes = await request(app)
      .get(`/api/admin/orders/export?period=custom&startDate=${todayStr}&endDate=${todayStr}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(customTodayRes.status).toBe(200);
    expect(customTodayRes.headers['x-export-count']).toBe('12');
  });
});
