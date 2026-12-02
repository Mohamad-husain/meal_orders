import { Request, Response } from 'express';
import mongoose from 'mongoose';
import ExcelJS from 'exceljs';
import { Order } from '../models/Order.js';
import { Meal } from '../models/Meal.js';
import { Customer } from '../models/Customer.js';
import { Notification } from '../models/Notification.js';
import { ENV } from '../config/env.js';
import { AuthRequest, OrderStatus, IOrderItem } from '../types/index.js';
import {
  getCurrencyDecimals,
  LEGACY_DEFAULT_CURRENCY,
  resolveCurrencyCode,
  toMajorUnits,
  toMinorUnits
} from '../utils/currency.js';
import { createPayloadHash, generateOrderNumber } from '../utils/idempotency.js';
import { calculateDateRange } from '../utils/dateRange.js';
import { getJerusalemTodayDateString, isValidDateString } from '../utils/dateUtils.js';
import { logSafeError } from '../utils/safeLogger.js';
import { WeeklyPlan } from '../models/WeeklyPlan.js';
import { isValidPhone } from '../utils/normalize.js';

const VALID_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  NEW: ['PREPARING', 'CANCELLED'],
  PREPARING: ['READY', 'CANCELLED'],
  READY: ['COMPLETED'],
  COMPLETED: [],
  CANCELLED: []
};

export async function createOrder(req: AuthRequest, res: Response): Promise<void> {
  if (!req.customer?.id) {
    res.status(401).json({
      success: false,
      code: 'UNAUTHORIZED',
      message: 'Customer authentication is required to place an order'
    });
    return;
  }

  const customerDoc = await Customer.findById(req.customer.id)
    .select('_id username phone isActive')
    .lean();

  if (!customerDoc) {
    res.status(401).json({
      success: false,
      code: 'UNAUTHORIZED',
      message: 'Invalid or expired customer session'
    });
    return;
  }

  if (customerDoc.isActive === false) {
    res.status(403).json({
      success: false,
      code: 'ACCOUNT_DISABLED',
      message: 'Your account has been disabled'
    });
    return;
  }

  const name = (customerDoc.username || '').trim();
  const phone = (customerDoc.phone || '').trim();

  if (!name || name.length < 2 || name.length > 100 || !phone || !isValidPhone(phone)) {
    res.status(400).json({
      success: false,
      code: 'INCOMPLETE_CUSTOMER_PROFILE',
      message: 'Your account is missing a valid username or phone number required to place an order'
    });
    return;
  }

  const { items, notes, idempotencyKey: bodyKey } = req.body || {};
  const headerKey = req.header('Idempotency-Key');
  const idempotencyKey = (headerKey || bodyKey || '').trim();

  // Validate items
  if (!Array.isArray(items) || items.length === 0) {
    res.status(400).json({
      success: false,
      code: 'VALIDATION_ERROR',
      message: 'Order must contain at least one item'
    });
    return;
  }

  // Clean and normalize items
  const normalizedItems: { mealId: string; quantity: number; reviewedPrice: number }[] = [];
  for (const item of items) {
    if (!item.mealId || !mongoose.Types.ObjectId.isValid(item.mealId)) {
      res.status(400).json({
        success: false,
        code: 'VALIDATION_ERROR',
        message: 'Invalid meal ID in items'
      });
      return;
    }
    const qty = parseInt(item.quantity, 10);
    if (isNaN(qty) || qty < 1) {
      res.status(400).json({
        success: false,
        code: 'VALIDATION_ERROR',
        message: 'Quantity must be at least 1'
      });
      return;
    }
    const revPrice = parseFloat(item.reviewedPrice);
    if (isNaN(revPrice) || revPrice < 0) {
      res.status(400).json({
        success: false,
        code: 'VALIDATION_ERROR',
        message: 'Reviewed price is required for verification'
      });
      return;
    }
    normalizedItems.push({
      mealId: item.mealId,
      quantity: qty,
      reviewedPrice: revPrice
    });
  }

  // Idempotency check if key provided
  let payloadHash = '';
  if (idempotencyKey) {
    payloadHash = createPayloadHash({
      customerId: customerDoc._id.toString(),
      customer: { name, phone },
      items: normalizedItems.sort((a, b) => a.mealId.localeCompare(b.mealId)),
      notes: (notes || '').trim()
    });

    const existingOrder = await Order.findOne({ idempotencyKey });
    if (existingOrder) {
      if (existingOrder.idempotencyHash === payloadHash) {
        res.status(200).json({
          success: true,
          isDuplicate: true,
          orderNumber: existingOrder.orderNumber,
          total: existingOrder.total,
          currency: existingOrder.currency,
          createdAt: existingOrder.createdAt
        });
        return;
      } else {
        res.status(409).json({
          success: false,
          code: 'IDEMPOTENCY_CONFLICT',
          message: 'Idempotency key reused with different order content'
        });
        return;
      }
    }
  }

  // Fetch current meals from DB (lean so missing legacy currency isn't masked)
  const mealIds = normalizedItems.map(i => i.mealId);
  const mealsFromDb = await Meal.find({ _id: { $in: mealIds } }).lean();
  const mealMap = new Map(mealsFromDb.map(m => [m._id.toString(), m]));

  const unavailableMeals: Array<{ mealId: string; name: { en: string; ar?: string } }> = [];
  const currencyMismatches: Array<{
    mealId: string;
    name: { en: string; ar?: string };
    mealCurrency: string;
    requiredCurrency: string;
  }> = [];
  const priceMismatches: Array<{
    mealId: string;
    name: { en: string; ar?: string };
    reviewedPrice: number;
    currentPrice: number;
    currency: string;
  }> = [];

  const orderItems: IOrderItem[] = [];
  let totalInCents = 0;

  for (const item of normalizedItems) {
    const meal = mealMap.get(item.mealId);
    if (!meal || !meal.isAvailable) {
      unavailableMeals.push({
        mealId: item.mealId,
        name: meal ? meal.name : { en: 'Unknown Meal', ar: '' }
      });
      continue;
    }

    const mealCurrency = resolveCurrencyCode(meal.currency, LEGACY_DEFAULT_CURRENCY);
    if (mealCurrency !== ENV.CURRENCY) {
      currencyMismatches.push({
        mealId: item.mealId,
        name: meal.name,
        mealCurrency,
        requiredCurrency: ENV.CURRENCY
      });
      continue;
    }

    const mealPriceInMinor = toMinorUnits(meal.price, ENV.CURRENCY);
    const reviewedPriceInMinor = toMinorUnits(item.reviewedPrice, ENV.CURRENCY);
    if (reviewedPriceInMinor !== mealPriceInMinor) {
      priceMismatches.push({
        mealId: item.mealId,
        name: meal.name,
        reviewedPrice: item.reviewedPrice,
        currentPrice: toMajorUnits(mealPriceInMinor, ENV.CURRENCY),
        currency: ENV.CURRENCY
      });
      continue;
    }

    const unitPrice = toMajorUnits(mealPriceInMinor, ENV.CURRENCY);
    const itemSubtotalInCents = mealPriceInMinor * item.quantity;
    totalInCents += itemSubtotalInCents;

    orderItems.push({
      mealId: meal._id.toString(),
      name: {
        en: meal.name.en,
        ar: meal.name.ar || ''
      },
      unitPrice,
      unitPriceInCents: mealPriceInMinor,
      quantity: item.quantity,
      subtotalInCents: itemSubtotalInCents
    });
  }

  if (unavailableMeals.length > 0) {
    res.status(400).json({
      success: false,
      code: 'MEAL_UNAVAILABLE',
      message: 'One or more meals are currently unavailable',
      unavailableMeals
    });
    return;
  }

  if (currencyMismatches.length > 0) {
    res.status(400).json({
      success: false,
      code: 'MEAL_CURRENCY_MISMATCH',
      message: `One or more meals still have legacy currency pricing and cannot be ordered in ${ENV.CURRENCY} until updated`,
      currencyMismatches
    });
    return;
  }

  if (priceMismatches.length > 0) {
    res.status(400).json({
      success: false,
      code: 'PRICE_MISMATCH',
      message: 'One or more meal prices have changed. Please review your cart.',
      priceMismatches
    });
    return;
  }

  const customerId = customerDoc._id;

  const order = new Order({
    orderNumber: generateOrderNumber(),
    customer: {
      name,
      phone
    },
    items: orderItems,
    total: toMajorUnits(totalInCents, ENV.CURRENCY),
    totalInCents,
    currency: ENV.CURRENCY,
    notes: (notes || '').trim(),
    status: 'NEW',
    idempotencyKey: idempotencyKey || undefined,
    idempotencyHash: payloadHash || undefined,
    customerId,
    version: 1
  });

  await order.save();

  // Atomically create Admin Notification for the new order (idempotent deduplication)
  const eventKey = `${order._id}_NEW_ORDER`;
  await Notification.updateOne(
    { eventKey, recipientType: 'ADMIN', recipientHash: 'ADMIN' },
    {
      $setOnInsert: {
        eventKey,
        type: 'NEW_ORDER',
        orderId: order._id,
        orderNumber: order.orderNumber,
        targetStatus: 'NEW',
        total: order.total,
        currency: order.currency,
        eventTime: order.createdAt || new Date(),
        recipientType: 'ADMIN',
        recipientHash: 'ADMIN',
        readBy: [],
        isRead: false
      }
    },
    { upsert: true }
  ).catch((err) => {
    logSafeError('Failed to create admin notification', err);
  });

  res.status(201).json({
    success: true,
    orderNumber: order.orderNumber,
    total: order.total,
    currency: order.currency,
    createdAt: order.createdAt
  });
}

export async function getAdminOrders(req: Request, res: Response): Promise<void> {
  const {
    status,
    search,
    startDate,
    endDate,
    type,
    pickupDateFilter,
    pickupStart,
    pickupEnd,
    page: pageQuery,
    limit: limitQuery
  } = req.query;
  const filter: any = {};

  if (status && typeof status === 'string' && status !== 'ALL') {
    filter.status = status.toUpperCase();
  }

  // Filter by order type: 'all' | 'instant' | 'scheduled'
  if (type && typeof type === 'string') {
    const lowerType = type.toLowerCase();
    if (lowerType === 'scheduled') {
      filter.isScheduled = true;
    } else if (lowerType === 'instant') {
      filter.isScheduled = { $ne: true };
    }
  }

  // Filter by pickup date
  const today = getJerusalemTodayDateString();
  if (pickupDateFilter === 'today') {
    filter.pickupDate = today;
  } else if (pickupDateFilter === 'upcoming') {
    filter.pickupDate = { $gte: today };
  } else if (pickupDateFilter === 'custom' || pickupStart || pickupEnd) {
    if (pickupStart && pickupEnd) {
      filter.pickupDate = { $gte: String(pickupStart), $lte: String(pickupEnd) };
    } else if (pickupStart) {
      filter.pickupDate = { $gte: String(pickupStart) };
    } else if (pickupEnd) {
      filter.pickupDate = { $lte: String(pickupEnd) };
    }
  }

  if (search && typeof search === 'string' && search.trim() !== '') {
    const term = search.trim();
    // Escape regex special chars
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(escaped, 'i');
    filter.$or = [
      { orderNumber: regex },
      { 'customer.name': regex },
      { 'customer.phone': regex }
    ];
  }

  if (startDate || endDate) {
    filter.createdAt = {};
    if (startDate && typeof startDate === 'string') {
      const parsedStart = new Date(startDate);
      if (!isNaN(parsedStart.getTime())) {
        filter.createdAt.$gte = parsedStart;
      }
    }
    if (endDate && typeof endDate === 'string') {
      const parsedEnd = new Date(endDate);
      if (!isNaN(parsedEnd.getTime())) {
        filter.createdAt.$lte = parsedEnd;
      }
    }
  }

  const total = await Order.countDocuments(filter);

  let ordersQuery = Order.find(filter).sort({ createdAt: -1 });

  let page = 1;
  let limit = total;
  let totalPages = 1;

  if (pageQuery !== undefined || limitQuery !== undefined) {
    page = Math.max(1, parseInt(String(pageQuery || '1'), 10) || 1);
    limit = Math.max(1, Math.min(100, parseInt(String(limitQuery || '10'), 10) || 10));
    totalPages = Math.max(1, Math.ceil(total / limit));
    const skip = (page - 1) * limit;
    ordersQuery = ordersQuery.skip(skip).limit(limit);
  }

  const orders = await ordersQuery.lean();

  res.json({
    success: true,
    orders: orders.map((o) => ({
      ...o,
      currency: resolveCurrencyCode(o.currency, LEGACY_DEFAULT_CURRENCY)
    })),
    total,
    page,
    totalPages
  });
}

export async function getAdminOrderById(req: Request, res: Response): Promise<void> {
  const { id } = req.params;
  const filter = mongoose.Types.ObjectId.isValid(id) ? { _id: id } : { orderNumber: id };
  const order = await Order.findOne(filter).lean();

  if (!order) {
    res.status(404).json({
      success: false,
      code: 'ORDER_NOT_FOUND',
      message: 'Order not found'
    });
    return;
  }

  res.json({
    success: true,
    order: {
      ...order,
      currency: resolveCurrencyCode(order.currency, LEGACY_DEFAULT_CURRENCY)
    }
  });
}

export async function updateOrderStatus(req: Request, res: Response): Promise<void> {
  const { id } = req.params;
  const { status: targetStatus, expectedStatus } = req.body;

  if (!targetStatus) {
    res.status(400).json({
      success: false,
      code: 'VALIDATION_ERROR',
      message: 'Target status is required'
    });
    return;
  }

  const filter = mongoose.Types.ObjectId.isValid(id) ? { _id: id } : { orderNumber: id };
  const order = await Order.findOne(filter);

  if (!order) {
    res.status(404).json({
      success: false,
      code: 'ORDER_NOT_FOUND',
      message: 'Order not found'
    });
    return;
  }

  // Concurrency check if expectedStatus was supplied by client
  if (expectedStatus && order.status !== expectedStatus) {
    res.status(409).json({
      success: false,
      code: 'ORDER_STATUS_CONFLICT',
      message: 'Order status has been updated by another admin. Please refresh.',
      currentStatus: order.status,
      order
    });
    return;
  }

  // Validate state machine transition
  const allowed = VALID_TRANSITIONS[order.status] || [];
  if (!allowed.includes(targetStatus as OrderStatus)) {
    res.status(400).json({
      success: false,
      code: 'INVALID_STATUS_TRANSITION',
      message: `Cannot transition order status from ${order.status} to ${targetStatus}`,
      currentStatus: order.status,
      allowedTransitions: allowed
    });
    return;
  }

  order.status = targetStatus as OrderStatus;
  order.version = (order.version || 0) + 1;
  await order.save();

  // If this order belongs to a weekly plan, keep the plan synchronized
  if (order.planId) {
    try {
      await WeeklyPlan.updateOne(
        { _id: order.planId, 'days.orderId': order._id },
        { $set: { 'days.$.status': targetStatus } }
      );
      const plan = await WeeklyPlan.findById(order.planId);
      if (plan && plan.days.every((d) => ['COMPLETED', 'CANCELLED'].includes(d.status))) {
        plan.status = plan.days.every((d) => d.status === 'CANCELLED') ? 'CANCELLED' : 'COMPLETED';
        await plan.save();
      }
    } catch (err) {
      logSafeError('Failed to sync order status to weekly plan', err);
    }
  }

  res.json({
    success: true,
    order
  });
}

function resolveTimezoneParam(raw?: unknown): string {
  if (typeof raw === 'string' && raw.trim()) {
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: raw.trim() });
      return raw.trim();
    } catch {
      return ENV.APP_TIMEZONE;
    }
  }
  return ENV.APP_TIMEZONE;
}

function formatOrderTimestampInTimezone(date: Date | string, timezone: string): string {
  const d = new Date(date);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  }).formatToParts(d);

  const get = (type: string) => parts.find((p) => p.type === type)?.value || '00';
  const hour = get('hour') === '24' ? '00' : get('hour');
  return `${get('year')}-${get('month')}-${get('day')} ${hour}:${get('minute')}:${get('second')}`;
}

const STATUS_LABELS: Record<'en' | 'ar', Record<string, string>> = {
  en: {
    NEW: 'New',
    PREPARING: 'Preparing',
    READY: 'Ready for Pickup',
    COMPLETED: 'Completed',
    CANCELLED: 'Cancelled'
  },
  ar: {
    NEW: 'جديد',
    PREPARING: 'قيد التحضير',
    READY: 'جاهز للاستلام',
    COMPLETED: 'مكتمل',
    CANCELLED: 'ملغى'
  }
};

export async function exportAdminOrders(req: Request, res: Response): Promise<void> {
  const {
    period = 'today',
    startDate: customStart,
    endDate: customEnd,
    timezone: tzQuery,
    locale: localeQuery = 'en',
    status,
    type,
    pickupDateFilter,
    search
  } = req.query;

  const periodValue = typeof period === 'string' ? period : 'today';
  if (!['today', 'last7days', 'last30days', 'custom'].includes(periodValue)) {
    res.status(400).json({
      success: false,
      code: 'VALIDATION_ERROR',
      message: 'Invalid export period. Must be today, last7days, last30days, or custom'
    });
    return;
  }

  if (periodValue === 'custom') {
    const startStr = typeof customStart === 'string' ? customStart.trim() : '';
    const endStr = typeof customEnd === 'string' ? customEnd.trim() : '';
    if (!startStr || !endStr || !isValidDateString(startStr) || !isValidDateString(endStr)) {
      res.status(400).json({
        success: false,
        code: 'VALIDATION_ERROR',
        message: 'Valid startDate and endDate (YYYY-MM-DD) are required for custom range'
      });
      return;
    }
    if (endStr < startStr) {
      res.status(400).json({
        success: false,
        code: 'VALIDATION_ERROR',
        message: 'endDate cannot be earlier than startDate'
      });
      return;
    }
  }

  const resolvedTimezone = resolveTimezoneParam(tzQuery);
  const range = calculateDateRange(
    periodValue,
    typeof customStart === 'string' ? customStart.trim() : undefined,
    typeof customEnd === 'string' ? customEnd.trim() : undefined,
    resolvedTimezone
  );

  const filter: Record<string, any> = {
    createdAt: {
      $gte: range.startDate,
      $lt: range.endDate
    }
  };

  if (status && typeof status === 'string' && status !== 'ALL') {
    filter.status = status.toUpperCase();
  }

  if (type && typeof type === 'string') {
    const lowerType = type.toLowerCase();
    if (lowerType === 'scheduled') {
      filter.isScheduled = true;
    } else if (lowerType === 'instant') {
      filter.isScheduled = { $ne: true };
    }
  }

  const today = getJerusalemTodayDateString();
  if (pickupDateFilter === 'today') {
    filter.pickupDate = today;
  } else if (pickupDateFilter === 'upcoming') {
    filter.pickupDate = { $gte: today };
  }

  if (search && typeof search === 'string' && search.trim() !== '') {
    const term = search.trim();
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(escaped, 'i');
    filter.$or = [
      { orderNumber: regex },
      { 'customer.name': regex },
      { 'customer.phone': regex }
    ];
  }

  const orders = await Order.find(filter).sort({ createdAt: -1 }).lean();

  if (orders.length === 0) {
    res.status(404).json({
      success: false,
      code: 'NO_ORDERS_FOUND',
      message: 'No orders found for the selected period'
    });
    return;
  }

  const lang: 'en' | 'ar' = localeQuery === 'ar' ? 'ar' : 'en';
  const isAr = lang === 'ar';

  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Meal Orders Admin';
  workbook.created = new Date();

  const sheet = workbook.addWorksheet(isAr ? 'الطلبات' : 'Orders', {
    views: [{ rightToLeft: isAr }]
  });

  sheet.columns = [
    { header: isAr ? 'رقم الطلب' : 'Order #', key: 'orderNumber', width: 20, style: { numFmt: '@' } },
    { header: isAr ? 'تاريخ الإنشاء' : 'Created At', key: 'createdAt', width: 22, style: { numFmt: '@' } },
    { header: isAr ? 'اسم العميل' : 'Customer Name', key: 'customerName', width: 24, style: { numFmt: '@' } },
    { header: isAr ? 'الهاتف' : 'Phone', key: 'customerPhone', width: 18, style: { numFmt: '@' } },
    { header: isAr ? 'الأصناف والكميات' : 'Items & Quantities', key: 'items', width: 42, style: { numFmt: '@' } },
    { header: isAr ? 'الإجمالي' : 'Total', key: 'total', width: 14, style: { numFmt: '0.000' } },
    { header: isAr ? 'العملة' : 'Currency', key: 'currency', width: 10, style: { numFmt: '@' } },
    { header: isAr ? 'الحالة' : 'Status', key: 'status', width: 18, style: { numFmt: '@' } }
  ];

  const headerRow = sheet.getRow(1);
  headerRow.font = { bold: true };
  headerRow.eachCell((cell) => {
    cell.numFmt = '@';
  });

  for (const order of orders) {
    const itemsSummary = (order.items || [])
      .map((item) => {
        const itemName = isAr && item.name?.ar ? item.name.ar : item.name?.en || item.name?.ar || '';
        return `${item.quantity}x ${itemName}`;
      })
      .join(', ');

    const statusText = STATUS_LABELS[lang][order.status] || String(order.status || '');
    const createdAtText = formatOrderTimestampInTimezone(order.createdAt, resolvedTimezone);
    const orderCurrency = resolveCurrencyCode(order.currency, LEGACY_DEFAULT_CURRENCY);
    const decimals = getCurrencyDecimals(orderCurrency);

    const row = sheet.addRow({
      orderNumber: String(order.orderNumber || ''),
      createdAt: String(createdAtText),
      customerName: String(order.customer?.name || ''),
      customerPhone: String(order.customer?.phone || ''),
      items: String(itemsSummary),
      total: Number(order.total || 0),
      currency: orderCurrency,
      status: String(statusText)
    });

    // Enforce explicit text format & string storage for all non-numeric columns
    // so Excel preserves leading zeros and never interprets text as formulas.
    const textKeys = ['orderNumber', 'createdAt', 'customerName', 'customerPhone', 'items', 'currency', 'status'] as const;
    for (const key of textKeys) {
      const cell = row.getCell(key);
      cell.value = String(cell.value ?? '');
      cell.numFmt = '@';
    }
    row.getCell('total').numFmt = decimals === 3 ? '0.000' : '0.00';
  }

  const buffer = await workbook.xlsx.writeBuffer();
  const dateTag = new Date().toISOString().slice(0, 10);
  const filename = `orders-export-${periodValue}-${dateTag}.xlsx`;

  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('X-Export-Count', String(orders.length));
  res.setHeader('X-Export-Timezone', resolvedTimezone);
  res.send(Buffer.from(buffer));
}
