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
import { WeeklyPlan } from '../models/WeeklyPlan.js';
import { backfillLegacyCurrency } from '../scripts/backfill-legacy-currency.js';

let mongoServer: MongoMemoryServer;
let adminToken: string;
let ipCounter = 100;

function nextTestIp(): string {
  ipCounter += 1;
  return `10.10.${Math.floor(ipCounter / 250)}.${(ipCounter % 250) + 1}`;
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
  await Promise.all([
    Admin.deleteMany({}),
    Customer.deleteMany({}),
    Meal.deleteMany({}),
    Order.deleteMany({}),
    WeeklyPlan.deleteMany({}),
    Notification.deleteMany({})
  ]);

  const passwordHash = await bcrypt.hash('AdminSecret123!', 10);
  await Admin.create({ email: 'admin@mealorders.com', passwordHash });

  const loginRes = await request(app)
    .post('/api/admin/auth/login')
    .set('X-Forwarded-For', nextTestIp())
    .send({ email: 'admin@mealorders.com', password: 'AdminSecret123!' });
  adminToken = loginRes.body.token;
});

describe('Admin Customer Profile Edit & Password Reset', () => {
  it('updates customer details with normalization, blocks duplicates, enforces admin role, preserves old orders, and uses updated data for new orders', async () => {
    const meal = await Meal.create({
      name: { en: 'Machboos Chicken', ar: 'مجبوس دجاج' },
      price: 1.25,
      priceInCents: 1250,
      currency: 'KWD',
      image: '/uploads/machboos.png',
      isAvailable: true
    });

    // Register two customers
    const reg1 = await request(app)
      .post('/api/customer/auth/register')
      .set('X-Forwarded-For', nextTestIp())
      .send({
        email: 'ali@example.com',
        username: 'Ali Hassan',
        phone: '99112233',
        password: 'OldPassword123!'
      });
    expect(reg1.status).toBe(201);
    const cust1Id = reg1.body.customer._id;
    const cust1Token = reg1.body.token;

    const reg2 = await request(app)
      .post('/api/customer/auth/register')
      .set('X-Forwarded-For', nextTestIp())
      .send({
        email: 'noor@example.com',
        username: 'Noor Ahmad',
        phone: '+965 55443322',
        password: 'Password123!'
      });
    expect(reg2.status).toBe(201);

    // Place initial order before profile edit
    const oldOrderRes = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${cust1Token}`)
      .send({
        items: [{ mealId: meal._id.toString(), quantity: 1, reviewedPrice: 1.25 }]
      });
    expect(oldOrderRes.status).toBe(201);
    const oldOrderNumber = oldOrderRes.body.orderNumber;

    // Non-admin (customer token) and unauthenticated callers are blocked
    const custEditAttempt = await request(app)
      .patch(`/api/admin/users/${cust1Id}`)
      .set('Authorization', `Bearer ${cust1Token}`)
      .send({ username: 'Hacker' });
    expect(custEditAttempt.status).toBe(403);

    const custPassAttempt = await request(app)
      .patch(`/api/admin/users/${cust1Id}/password`)
      .set('Authorization', `Bearer ${cust1Token}`)
      .send({ password: 'NewPassword123!', confirmPassword: 'NewPassword123!' });
    expect(custPassAttempt.status).toBe(403);

    const unauthAttempt = await request(app)
      .patch(`/api/admin/users/${cust1Id}`)
      .send({ username: 'Anon' });
    expect(unauthAttempt.status).toBe(401);

    // Reject duplicate email (case-insensitive) and duplicate normalized phone
    const dupEmailRes = await request(app)
      .patch(`/api/admin/users/${cust1Id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        username: 'Ali Updated',
        email: 'NOOR@example.com',
        phone: '99112233'
      });
    expect(dupEmailRes.status).toBe(409);
    expect(dupEmailRes.body.code).toBe('EMAIL_EXISTS');

    const dupPhoneRes = await request(app)
      .patch(`/api/admin/users/${cust1Id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        username: 'Ali Updated',
        email: 'ali.new@example.com',
        phone: '00965-5544-3322'
      });
    expect(dupPhoneRes.status).toBe(409);
    expect(dupPhoneRes.body.code).toBe('PHONE_EXISTS');

    // Valid edit with mixed casing & phone formatting
    const updateRes = await request(app)
      .patch(`/api/admin/users/${cust1Id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        username: '  Ali Al-Kuwaiti ',
        email: '  Ali.Updated@Example.COM ',
        phone: '+965 6677-8899'
      });
    expect(updateRes.status).toBe(200);
    expect(updateRes.body.user.username).toBe('Ali Al-Kuwaiti');
    expect(updateRes.body.user.email).toBe('ali.updated@example.com');
    expect(updateRes.body.user.phone).toBe('+96566778899');
    expect(updateRes.body.user.passwordHash).toBeUndefined();

    // Customer can log in with new email or new phone and still sees linked old order
    const loginNewEmail = await request(app)
      .post('/api/customer/auth/login')
      .set('X-Forwarded-For', nextTestIp())
      .send({ identifier: 'ali.updated@example.com', password: 'OldPassword123!' });
    expect(loginNewEmail.status).toBe(200);

    const loginNewPhone = await request(app)
      .post('/api/customer/auth/login')
      .set('X-Forwarded-For', nextTestIp())
      .send({ identifier: '00965 6677 8899', password: 'OldPassword123!' });
    expect(loginNewPhone.status).toBe(200);
    const refreshedToken = loginNewPhone.body.token;

    const myOrdersRes = await request(app)
      .get('/api/customer/orders')
      .set('Authorization', `Bearer ${refreshedToken}`);
    expect(myOrdersRes.status).toBe(200);
    expect(myOrdersRes.body.orders).toHaveLength(1);
    expect(myOrdersRes.body.orders[0].orderNumber).toBe(oldOrderNumber);

    // Previous order snapshot retains original customer name & phone
    const oldOrderAdmin = await request(app)
      .get(`/api/admin/orders/${oldOrderNumber}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(oldOrderAdmin.status).toBe(200);
    expect(oldOrderAdmin.body.order.customer.name).toBe('Ali Hassan');
    expect(oldOrderAdmin.body.order.customer.phone).toBe('99112233');

    // Subsequent order uses updated customer name & phone
    const newOrderRes = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${refreshedToken}`)
      .send({
        items: [{ mealId: meal._id.toString(), quantity: 1, reviewedPrice: 1.25 }]
      });
    expect(newOrderRes.status).toBe(201);
    const newOrderAdmin = await request(app)
      .get(`/api/admin/orders/${newOrderRes.body.orderNumber}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(newOrderAdmin.body.order.customer.name).toBe('Ali Al-Kuwaiti');
    expect(newOrderAdmin.body.order.customer.phone).toBe('+96566778899');
  });

  it('changes customer password securely and invalidates previous customer sessions', async () => {
    const reg = await request(app)
      .post('/api/customer/auth/register')
      .set('X-Forwarded-For', nextTestIp())
      .send({
        email: 'fahad@example.com',
        username: 'Fahad',
        phone: '99887766',
        password: 'InitialPassword123!'
      });
    expect(reg.status).toBe(201);
    const customerId = reg.body.customer._id;
    const oldSessionToken = reg.body.token;

    // Validate mismatch & short password rejection
    const mismatchRes = await request(app)
      .patch(`/api/admin/users/${customerId}/password`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ password: 'NewPassword123!', confirmPassword: 'DifferentPassword!' });
    expect(mismatchRes.status).toBe(400);
    expect(mismatchRes.body.code).toBe('PASSWORD_MISMATCH');

    const shortRes = await request(app)
      .patch(`/api/admin/users/${customerId}/password`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ password: '123', confirmPassword: '123' });
    expect(shortRes.status).toBe(400);

    // Admin updates password without old password
    const resetRes = await request(app)
      .patch(`/api/admin/users/${customerId}/password`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ password: 'ResetPassword999!', confirmPassword: 'ResetPassword999!' });
    expect(resetRes.status).toBe(200);
    expect(resetRes.body.success).toBe(true);
    expect(resetRes.body.user.passwordHash).toBeUndefined();
    expect(resetRes.body.user.tokenVersion).toBeUndefined();

    // Previous session token MUST be invalidated immediately
    const oldMe = await request(app)
      .get('/api/customer/auth/me')
      .set('Authorization', `Bearer ${oldSessionToken}`);
    expect(oldMe.status).toBe(401);
    expect(oldMe.body.code).toBe('SESSION_INVALIDATED');

    const oldOrders = await request(app)
      .get('/api/customer/orders')
      .set('Authorization', `Bearer ${oldSessionToken}`);
    expect(oldOrders.status).toBe(401);

    // Old password no longer works
    const oldPassLogin = await request(app)
      .post('/api/customer/auth/login')
      .set('X-Forwarded-For', nextTestIp())
      .send({ identifier: 'fahad@example.com', password: 'InitialPassword123!' });
    expect(oldPassLogin.status).toBe(401);

    // New password logs in cleanly
    const newPassLogin = await request(app)
      .post('/api/customer/auth/login')
      .set('X-Forwarded-For', nextTestIp())
      .send({ identifier: 'fahad@example.com', password: 'ResetPassword999!' });
    expect(newPassLogin.status).toBe(200);
    expect(newPassLogin.body.token).toBeDefined();

    const newMe = await request(app)
      .get('/api/customer/auth/me')
      .set('Authorization', `Bearer ${newPassLogin.body.token}`);
    expect(newMe.status).toBe(200);
  });
});

describe('Kuwaiti Dinar (KWD / KD) Precision, Legacy EGP Protection & Historical Orders', () => {
  it('supports 3-decimal fils prices (e.g. 1.250 KD * 3 = 3.750 KD) across meal, order, dashboard, and Excel export', async () => {
    const custReg = await request(app)
      .post('/api/customer/auth/register')
      .set('X-Forwarded-For', nextTestIp())
      .send({
        email: 'kduser@example.com',
        username: 'Khaled KD',
        phone: '+96590001111',
        password: 'Password123!'
      });
    const customerToken = custReg.body.token;

    // Admin creates 1.250 KWD and 1.255 KWD meals
    const mealRes = await request(app)
      .post('/api/admin/meals')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        nameEn: 'Kuwaiti Mutabbaq',
        nameAr: 'مطبق كويتي',
        price: '1.250',
        image: '/uploads/mutabbaq.png',
        isAvailable: true
      });
    expect(mealRes.status).toBe(201);
    expect(mealRes.body.meal.currency).toBe('KWD');
    expect(mealRes.body.meal.price).toBe(1.25);
    expect(mealRes.body.meal.priceInCents).toBe(1250);

    const meal2Res = await request(app)
      .post('/api/admin/meals')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        nameEn: 'Fils Special Drink',
        nameAr: 'مشروب خاص',
        price: '1.255',
        image: '/uploads/drink.png',
        isAvailable: true
      });
    expect(meal2Res.status).toBe(201);
    expect(meal2Res.body.meal.price).toBe(1.255);
    expect(meal2Res.body.meal.priceInCents).toBe(1255);

    // Order qty 3 of 1.250 + qty 3 of 1.255 => 3.750 + 3.765 = 7.515 KWD (7515 fils)
    const orderRes = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        items: [
          { mealId: mealRes.body.meal._id, quantity: 3, reviewedPrice: 1.25 },
          { mealId: meal2Res.body.meal._id, quantity: 3, reviewedPrice: 1.255 }
        ]
      });
    expect(orderRes.status).toBe(201);
    expect(orderRes.body.currency).toBe('KWD');
    expect(orderRes.body.total).toBe(7.515);

    // Check admin detail
    const adminDetail = await request(app)
      .get(`/api/admin/orders/${orderRes.body.orderNumber}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminDetail.status).toBe(200);
    expect(adminDetail.body.order.currency).toBe('KWD');
    expect(adminDetail.body.order.total).toBe(7.515);
    expect(adminDetail.body.order.totalInCents).toBe(7515);
    expect(adminDetail.body.order.items[0].subtotalInCents).toBe(3750);
    expect(adminDetail.body.order.items[1].subtotalInCents).toBe(3765);

    // Check Excel export preserves 3 decimal precision and KWD currency
    const exportRes = await request(app)
      .get(`/api/admin/orders/export?period=today&search=${orderRes.body.orderNumber}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .buffer(true)
      .parse(binaryParser);
    expect(exportRes.status).toBe(200);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(exportRes.body);
    const row = wb.getWorksheet(1)!.getRow(2);
    expect(row.getCell(6).value).toBe(7.515);
    expect(row.getCell(6).numFmt).toBe('0.000');
    expect(row.getCell(7).value).toBe('KWD');
  });

  it('prevents legacy EGP meals from being ordered in KWD until admin sets their KD price, while preserving historical EGP orders', async () => {
    const custReg = await request(app)
      .post('/api/customer/auth/register')
      .set('X-Forwarded-For', nextTestIp())
      .send({
        email: 'legacy@example.com',
        username: 'Legacy Buyer',
        phone: '+96591112222',
        password: 'Password123!'
      });
    const customerToken = custReg.body.token;

    // Seed legacy EGP meal AND raw missing-currency meal directly
    const egpMeal = await Meal.create({
      name: { en: 'Old EGP Koshary', ar: 'كشري قديم' },
      price: 45.0,
      priceInCents: 4500,
      currency: 'EGP',
      image: '/uploads/koshary.png',
      isAvailable: true
    });

    // Public menu must NOT display legacy EGP meal as KD
    const publicMenuBefore = await request(app).get('/api/meals');
    expect(publicMenuBefore.status).toBe(200);
    expect(publicMenuBefore.body.meals.find((m: any) => m._id === egpMeal._id.toString())).toBeUndefined();

    // Direct order attempt using legacy EGP meal must be rejected
    const blockedOrder = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        items: [{ mealId: egpMeal._id.toString(), quantity: 1, reviewedPrice: 45.0 }]
      });
    expect(blockedOrder.status).toBe(400);
    expect(blockedOrder.body.code).toBe('MEAL_CURRENCY_MISMATCH');

    // Admin meals list flags it as needing currency update and preserves EGP
    const adminMealsBefore = await request(app)
      .get('/api/admin/meals')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminMealsBefore.status).toBe(200);
    const flagged = adminMealsBefore.body.meals.find((m: any) => m._id === egpMeal._id.toString());
    expect(flagged.currency).toBe('EGP');
    expect(flagged.price).toBe(45);
    expect(flagged.needsCurrencyUpdate).toBe(true);

    // Toggling availability alone does NOT mark EGP meal as KWD
    const toggleRes = await request(app)
      .patch(`/api/admin/meals/${egpMeal._id.toString()}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isAvailable: false });
    expect(toggleRes.status).toBe(200);
    expect(toggleRes.body.meal.currency).toBe('EGP');
    expect(toggleRes.body.meal.needsCurrencyUpdate).toBe(true);

    // Admin sets explicit KD price (1.250 KD) and re-enables availability
    const kdUpdateRes = await request(app)
      .patch(`/api/admin/meals/${egpMeal._id.toString()}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ price: '1.250', isAvailable: true });
    expect(kdUpdateRes.status).toBe(200);
    expect(kdUpdateRes.body.meal.currency).toBe('KWD');
    expect(kdUpdateRes.body.meal.price).toBe(1.25);
    expect(kdUpdateRes.body.meal.priceInCents).toBe(1250);
    expect(kdUpdateRes.body.meal.needsCurrencyUpdate).toBe(false);

    // Now customer sees it on public menu and can order 2 * 1.250 = 2.500 KD
    const publicMenuAfter = await request(app).get('/api/meals');
    expect(publicMenuAfter.body.meals.some((m: any) => m._id === egpMeal._id.toString())).toBe(true);

    const kdOrderRes = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        items: [{ mealId: egpMeal._id.toString(), quantity: 2, reviewedPrice: 1.25 }]
      });
    expect(kdOrderRes.status).toBe(201);
    expect(kdOrderRes.body.currency).toBe('KWD');
    expect(kdOrderRes.body.total).toBe(2.5);

    // Complete the KD order
    await Order.updateOne({ orderNumber: kdOrderRes.body.orderNumber }, { $set: { status: 'COMPLETED' } });

    // Seed historical EGP order AND legacy order inserted raw without a `currency` field
    const now = new Date();
    await Order.create({
      orderNumber: 'MO-OLD-EGP-1',
      customer: { name: 'Historical EGP', phone: '01011223344' },
      items: [{ mealId: egpMeal._id, name: { en: 'Old Koshary' }, unitPrice: 45, unitPriceInCents: 4500, quantity: 2, subtotalInCents: 9000 }],
      total: 90,
      totalInCents: 9000,
      currency: 'EGP',
      status: 'COMPLETED',
      createdAt: now
    });

    await Order.collection.insertOne({
      orderNumber: 'MO-RAW-NOCURR-1',
      customer: { name: 'Raw Legacy', phone: '01099887766' },
      items: [{ mealId: egpMeal._id, name: { en: 'Raw Dish' }, unitPrice: 50, unitPriceInCents: 5000, quantity: 1, subtotalInCents: 5000 }],
      total: 50,
      totalInCents: 5000,
      status: 'COMPLETED',
      createdAt: now,
      updatedAt: now
    });

    // Dashboard orders list & detail preserve EGP on legacy orders
    const adminOrders = await request(app)
      .get('/api/admin/orders?search=MO-OLD-EGP-1')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminOrders.body.orders[0].currency).toBe('EGP');
    expect(adminOrders.body.orders[0].total).toBe(90);

    const rawOrderAdmin = await request(app)
      .get('/api/admin/orders/MO-RAW-NOCURR-1')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(rawOrderAdmin.body.order.currency).toBe('EGP');
    expect(rawOrderAdmin.body.order.total).toBe(50);

    // Excel export preserves both EGP (0.00) and KWD (0.000) accurately
    const exportMixedRes = await request(app)
      .get('/api/admin/orders/export?period=today&locale=en')
      .set('Authorization', `Bearer ${adminToken}`)
      .buffer(true)
      .parse(binaryParser);
    expect(exportMixedRes.status).toBe(200);
    const wbMixed = new ExcelJS.Workbook();
    await wbMixed.xlsx.load(exportMixedRes.body);
    const sheet = wbMixed.getWorksheet(1)!;
    const exportedRows: any[] = [];
    sheet.eachRow((r, idx) => {
      if (idx > 1) exportedRows.push(r);
    });
    const egpRow = exportedRows.find((r) => r.getCell(1).value === 'MO-OLD-EGP-1');
    const rawRow = exportedRows.find((r) => r.getCell(1).value === 'MO-RAW-NOCURR-1');
    const kwdRow = exportedRows.find((r) => r.getCell(1).value === kdOrderRes.body.orderNumber);
    expect(egpRow.getCell(6).value).toBe(90);
    expect(egpRow.getCell(7).value).toBe('EGP');
    expect(rawRow.getCell(6).value).toBe(50);
    expect(rawRow.getCell(7).value).toBe('EGP');
    expect(kwdRow.getCell(6).value).toBe(2.5);
    expect(kwdRow.getCell(6).numFmt).toBe('0.000');
    expect(kwdRow.getCell(7).value).toBe('KWD');

    // Analytics separates KWD and EGP cleanly without mixing cents & fils
    const analyticsRes = await request(app)
      .get('/api/admin/analytics/overview?period=today')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(analyticsRes.status).toBe(200);
    expect(analyticsRes.body.metrics.totalsByCurrency.KWD.total).toBe(2.5);
    expect(analyticsRes.body.metrics.totalsByCurrency.EGP.total).toBe(140);
    expect(analyticsRes.body.metrics.completedOrdersValue).toBe(2.5);

    // Local migration helper test: dry-run reports 1 missing-currency order without mutating, apply backfills EGP cleanly
    const dryReport = await backfillLegacyCurrency({ dryRun: true });
    expect(dryReport.missingCurrencyCounts.orders).toBe(1);
    expect(dryReport.modifiedCounts.orders).toBe(0);

    const applyReport = await backfillLegacyCurrency({ dryRun: false });
    expect(applyReport.modifiedCounts.orders).toBe(1);
    const backfilledDoc = await Order.collection.findOne({ orderNumber: 'MO-RAW-NOCURR-1' });
    expect(backfilledDoc?.currency).toBe('EGP');
    expect(backfilledDoc?.total).toBe(50);
  });

  it('allows admin to delete a meal with authorization checks while preserving past order snapshots', async () => {
    const custReg = await request(app)
      .post('/api/customer/auth/register')
      .set('X-Forwarded-For', nextTestIp())
      .send({
        email: 'deltest@example.com',
        username: 'Delete Tester',
        phone: '+96591234567',
        password: 'Password123!'
      });
    const customerToken = custReg.body.token;

    const meal = await Meal.create({
      name: { en: 'Temp Dish', ar: 'وجبة مؤقتة' },
      price: 1.5,
      priceInCents: 1500,
      currency: 'KWD',
      image: '/uploads/temp.png',
      isAvailable: true
    });
    const tempMealId = meal._id.toString();

    const orderRes = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        items: [{ mealId: tempMealId, quantity: 2, reviewedPrice: 1.5 }]
      });
    expect(orderRes.status).toBe(201);

    // Unauthenticated and customer attempts must fail
    const unauthDel = await request(app).delete(`/api/admin/meals/${tempMealId}`);
    expect(unauthDel.status).toBe(401);

    const custDel = await request(app)
      .delete(`/api/admin/meals/${tempMealId}`)
      .set('Authorization', `Bearer ${customerToken}`);
    expect(custDel.status).toBe(403);

    // Invalid ID returns 400
    const badIdDel = await request(app)
      .delete('/api/admin/meals/not-an-id')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(badIdDel.status).toBe(400);

    // Admin deletes the meal
    const delRes = await request(app)
      .delete(`/api/admin/meals/${tempMealId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(delRes.status).toBe(200);
    expect(delRes.body.success).toBe(true);
    expect(delRes.body.deletedId).toBe(tempMealId);

    // Deleting again returns 404
    const delAgain = await request(app)
      .delete(`/api/admin/meals/${tempMealId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(delAgain.status).toBe(404);

    // Meal no longer appears in public or admin meals
    const adminMeals = await request(app)
      .get('/api/admin/meals')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminMeals.body.meals.find((m: any) => m._id === tempMealId)).toBeUndefined();

    // Past order referencing the deleted meal remains intact
    const pastOrder = await request(app)
      .get(`/api/admin/orders/${orderRes.body.orderNumber}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(pastOrder.status).toBe(200);
    expect(pastOrder.body.order.total).toBe(3);
    expect(pastOrder.body.order.items[0].name.en).toBe('Temp Dish');
  });
});
