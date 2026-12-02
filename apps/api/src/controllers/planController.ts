import { Request, Response } from 'express';
import mongoose from 'mongoose';
import { WeeklyPlan, IWeeklyPlanDay } from '../models/WeeklyPlan.js';
import { Order, IOrderItemDoc } from '../models/Order.js';
import { Meal } from '../models/Meal.js';
import { Customer } from '../models/Customer.js';
import { Notification } from '../models/Notification.js';
import { ENV } from '../config/env.js';
import { hashGuestToken } from '../utils/guestToken.js';
import {
  LEGACY_DEFAULT_CURRENCY,
  resolveCurrencyCode,
  toMajorUnits,
  toMinorUnits
} from '../utils/currency.js';
import { createPayloadHash, generateOrderNumber, generatePlanNumber } from '../utils/idempotency.js';
import { isValidDateString, isDateInPast, getDaysDiff } from '../utils/dateUtils.js';
import { logSafeError } from '../utils/safeLogger.js';
import { AuthRequest } from '../types/index.js';
import { toCustomerOrderDTO, toCustomerPlanDTO } from '../utils/customerDto.js';
import { isValidPhone } from '../utils/normalize.js';

export async function createWeeklyPlan(req: AuthRequest, res: Response): Promise<void> {
  if (!req.customer?.id) {
    res.status(401).json({
      success: false,
      code: 'UNAUTHORIZED',
      message: 'Customer authentication is required to create a weekly plan'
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
      message: 'Your account is missing a valid username or phone number required to create a plan'
    });
    return;
  }

  const { startDate, endDate, days, idempotencyKey: bodyKey } = req.body || {};
  const headerKey = req.header('Idempotency-Key');
  const idempotencyKey = (headerKey || bodyKey || '').trim();

  // Validate dates
  if (!startDate || !isValidDateString(startDate)) {
    res.status(400).json({
      success: false,
      code: 'VALIDATION_ERROR',
      message: 'Valid start date (YYYY-MM-DD) is required'
    });
    return;
  }

  if (!endDate || !isValidDateString(endDate)) {
    res.status(400).json({
      success: false,
      code: 'VALIDATION_ERROR',
      message: 'Valid end date (YYYY-MM-DD) is required'
    });
    return;
  }

  if (endDate < startDate) {
    res.status(400).json({
      success: false,
      code: 'VALIDATION_ERROR',
      message: 'End date cannot be before start date'
    });
    return;
  }

  if (getDaysDiff(startDate, endDate) > 6) {
    res.status(400).json({
      success: false,
      code: 'VALIDATION_ERROR',
      message: 'A weekly plan can span at most 7 consecutive days'
    });
    return;
  }

  // Validate days
  if (!Array.isArray(days) || days.length === 0) {
    res.status(400).json({
      success: false,
      code: 'VALIDATION_ERROR',
      message: 'At least one day is required in the plan'
    });
    return;
  }

  if (days.length > 7) {
    res.status(400).json({
      success: false,
      code: 'VALIDATION_ERROR',
      message: 'Cannot schedule more than 7 days in a single weekly plan'
    });
    return;
  }

  const seenPickupDates = new Set<string>();

  for (const day of days) {
    if (!day.pickupDate || !isValidDateString(day.pickupDate)) {
      res.status(400).json({
        success: false,
        code: 'VALIDATION_ERROR',
        message: 'Each scheduled day must have a valid pickupDate (YYYY-MM-DD)'
      });
      return;
    }

    if (day.pickupDate < startDate || day.pickupDate > endDate) {
      res.status(400).json({
        success: false,
        code: 'VALIDATION_ERROR',
        message: `Pickup date ${day.pickupDate} is outside the selected week range (${startDate} to ${endDate})`
      });
      return;
    }

    if (isDateInPast(day.pickupDate)) {
      res.status(400).json({
        success: false,
        code: 'PAST_DATE_NOT_ALLOWED',
        message: `Pickup date ${day.pickupDate} has already passed`,
        pickupDate: day.pickupDate
      });
      return;
    }

    if (seenPickupDates.has(day.pickupDate)) {
      res.status(400).json({
        success: false,
        code: 'DUPLICATE_PICKUP_DATE',
        message: `Pickup date ${day.pickupDate} appears more than once in the plan`,
        pickupDate: day.pickupDate
      });
      return;
    }
    seenPickupDates.add(day.pickupDate);

    // Validate at least 1 meal per selected day
    if (!Array.isArray(day.items) || day.items.length === 0) {
      res.status(400).json({
        success: false,
        code: 'VALIDATION_ERROR',
        message: `At least one meal must be selected for ${day.pickupDate}`,
        pickupDate: day.pickupDate
      });
      return;
    }

    for (const item of day.items) {
      if (!item.mealId || !mongoose.Types.ObjectId.isValid(item.mealId)) {
        res.status(400).json({
          success: false,
          code: 'VALIDATION_ERROR',
          message: `Invalid mealId on ${day.pickupDate}`,
          pickupDate: day.pickupDate
        });
        return;
      }
      const qty = parseInt(item.quantity, 10);
      if (isNaN(qty) || qty < 1) {
        res.status(400).json({
          success: false,
          code: 'VALIDATION_ERROR',
          message: `Quantity must be at least 1 on ${day.pickupDate}`,
          pickupDate: day.pickupDate
        });
        return;
      }
      const revPrice = parseFloat(item.reviewedPrice);
      if (isNaN(revPrice) || revPrice < 0) {
        res.status(400).json({
          success: false,
          code: 'VALIDATION_ERROR',
          message: `Reviewed price is required for item on ${day.pickupDate}`,
          pickupDate: day.pickupDate
        });
        return;
      }
    }
  }

  const customerId = customerDoc._id;

  // Normalized payload for idempotency
  const normalizedPayload = {
    customerId: customerId.toString(),
    customer: { name, phone },
    startDate,
    endDate,
    days: days.map((d: any) => ({
      pickupDate: d.pickupDate,
      items: d.items.map((i: any) => ({
        mealId: String(i.mealId),
        quantity: parseInt(i.quantity, 10),
        reviewedPrice: parseFloat(i.reviewedPrice)
      })),
      notes: (d.notes || '').trim()
    }))
  };

  const payloadHash = createPayloadHash(normalizedPayload);

  // Idempotency check
  if (idempotencyKey) {
    const existing = await WeeklyPlan.findOne({ idempotencyKey });
    if (existing) {
      if (existing.idempotencyHash === payloadHash) {
        const existingOrders = await Order.find({ planId: existing._id }).sort({ pickupDate: 1 });
        res.status(200).json({
          success: true,
          plan: toCustomerPlanDTO(existing),
          orders: existingOrders.map(toCustomerOrderDTO),
          idempotentReplay: true
        });
        return;
      } else {
        res.status(409).json({
          success: false,
          code: 'IDEMPOTENCY_CONFLICT',
          message: 'An existing weekly plan exists with the same Idempotency-Key but different payload'
        });
        return;
      }
    }
  }

  // Load and verify all meals from DB
  const allMealIds = Array.from(
    new Set(days.flatMap((d: any) => d.items.map((i: any) => String(i.mealId))))
  );

  const meals = await Meal.find({ _id: { $in: allMealIds } }).lean();
  const mealMap = new Map<string, any>(meals.map((m) => [m._id.toString(), m]));

  for (const day of days) {
    for (const item of day.items) {
      const meal = mealMap.get(String(item.mealId));
      if (!meal) {
        res.status(400).json({
          success: false,
          code: 'MEAL_NOT_FOUND',
          message: `Meal not found for day ${day.pickupDate}`,
          pickupDate: day.pickupDate,
          mealId: item.mealId
        });
        return;
      }

      if (!meal.isAvailable) {
        res.status(400).json({
          success: false,
          code: 'MEAL_UNAVAILABLE',
          message: `Meal "${meal.name?.en || meal.name?.ar}" is not available for ${day.pickupDate}`,
          pickupDate: day.pickupDate,
          mealId: item.mealId,
          mealName: meal.name
        });
        return;
      }

      const mealCurrency = resolveCurrencyCode(meal.currency, LEGACY_DEFAULT_CURRENCY);
      if (mealCurrency !== ENV.CURRENCY) {
        res.status(400).json({
          success: false,
          code: 'MEAL_CURRENCY_MISMATCH',
          message: `Meal "${meal.name?.en || meal.name?.ar}" still uses ${mealCurrency} pricing and cannot be ordered in ${ENV.CURRENCY} until updated`,
          pickupDate: day.pickupDate,
          mealId: item.mealId,
          mealName: meal.name,
          mealCurrency,
          requiredCurrency: ENV.CURRENCY
        });
        return;
      }

      const dbPriceInCents = toMinorUnits(meal.price, ENV.CURRENCY);
      const reviewedPriceInCents = toMinorUnits(parseFloat(item.reviewedPrice), ENV.CURRENCY);

      if (dbPriceInCents !== reviewedPriceInCents) {
        res.status(400).json({
          success: false,
          code: 'PRICE_MISMATCH',
          message: `Price for "${meal.name?.en || meal.name?.ar}" on ${day.pickupDate} has changed from ${item.reviewedPrice} to ${toMajorUnits(dbPriceInCents, ENV.CURRENCY)} ${ENV.CURRENCY}`,
          pickupDate: day.pickupDate,
          mealId: item.mealId,
          mealName: meal.name,
          currentPrice: toMajorUnits(dbPriceInCents, ENV.CURRENCY),
          reviewedPrice: item.reviewedPrice,
          currency: ENV.CURRENCY
        });
        return;
      }
    }
  }

  // Calculate day totals and prepare daily orders
  const planNumber = generatePlanNumber();
  let planTotalInCents = 0;

  const preparedDays: {
    pickupDate: string;
    orderNumber: string;
    items: IOrderItemDoc[];
    dayTotal: number;
    dayTotalInCents: number;
    itemCount: number;
    notes?: string;
  }[] = [];

  for (const day of days) {
    let dayTotalInCents = 0;
    let dayItemCount = 0;
    const orderItems: IOrderItemDoc[] = [];

    for (const item of day.items) {
      const meal = mealMap.get(String(item.mealId))!;
      const unitPriceInCents = toMinorUnits(meal.price, ENV.CURRENCY);
      const quantity = parseInt(item.quantity, 10);
      const subtotalInCents = unitPriceInCents * quantity;

      dayTotalInCents += subtotalInCents;
      dayItemCount += quantity;

      orderItems.push({
        mealId: meal._id,
        name: {
          en: meal.name?.en || '',
          ar: meal.name?.ar || ''
        },
        unitPrice: toMajorUnits(unitPriceInCents, ENV.CURRENCY),
        unitPriceInCents,
        quantity,
        subtotalInCents
      });
    }

    planTotalInCents += dayTotalInCents;

    preparedDays.push({
      pickupDate: day.pickupDate,
      orderNumber: generateOrderNumber(),
      items: orderItems,
      dayTotal: toMajorUnits(dayTotalInCents, ENV.CURRENCY),
      dayTotalInCents,
      itemCount: dayItemCount,
      notes: (day.notes || '').trim()
    });
  }

  // Sort prepared days chronologically
  preparedDays.sort((a, b) => a.pickupDate.localeCompare(b.pickupDate));

  // Atomic creation: Create Plan and Orders
  const createdOrderIds: mongoose.Types.ObjectId[] = [];
  try {
    const planId = new mongoose.Types.ObjectId();
    const planDaysSummary: IWeeklyPlanDay[] = [];
    const orderDocs: any[] = [];

    for (const prep of preparedDays) {
      const orderId = new mongoose.Types.ObjectId();
      createdOrderIds.push(orderId);

      orderDocs.push({
        _id: orderId,
        orderNumber: prep.orderNumber,
        customer: { name, phone },
        items: prep.items,
        total: prep.dayTotal,
        totalInCents: prep.dayTotalInCents,
        currency: ENV.CURRENCY,
        notes: prep.notes || '',
        status: 'NEW',
        customerId,
        planId,
        planNumber,
        pickupDate: prep.pickupDate,
        isScheduled: true,
        version: 0
      });

      planDaysSummary.push({
        pickupDate: prep.pickupDate,
        orderId,
        orderNumber: prep.orderNumber,
        dayTotal: prep.dayTotal,
        dayTotalInCents: prep.dayTotalInCents,
        itemCount: prep.itemCount,
        status: 'NEW'
      });
    }

    // Insert orders
    const insertedOrders = await Order.insertMany(orderDocs);

    // Insert plan
    const plan = await WeeklyPlan.create({
      _id: planId,
      planNumber,
      customerId,
      customer: { name, phone },
      startDate,
      endDate,
      days: planDaysSummary,
      total: toMajorUnits(planTotalInCents, ENV.CURRENCY),
      totalInCents: planTotalInCents,
      currency: ENV.CURRENCY,
      status: 'ACTIVE',
      idempotencyKey: idempotencyKey || undefined,
      idempotencyHash: idempotencyKey ? payloadHash : undefined
    });

    // Create 1 admin notification for the new plan
    const adminEventKey = `${plan._id}_NEW_PLAN`;
    await Notification.updateOne(
      { eventKey: adminEventKey, recipientType: 'ADMIN', recipientHash: 'ADMIN' },
      {
        $setOnInsert: {
          eventKey: adminEventKey,
          type: 'NEW_PLAN',
          planId: plan._id,
          planNumber: plan.planNumber,
          daysCount: plan.days.length,
          targetStatus: 'NEW',
          total: plan.total,
          currency: ENV.CURRENCY,
          eventTime: new Date(),
          recipientType: 'ADMIN',
          recipientHash: 'ADMIN',
          readBy: [],
          isRead: false
        }
      },
      { upsert: true }
    ).catch((err) => {
      logSafeError('Failed to create admin notification for new plan', err);
    });

    res.status(201).json({
      success: true,
      plan: toCustomerPlanDTO(plan),
      orders: insertedOrders.map(toCustomerOrderDTO)
    });
  } catch (error: any) {
    logSafeError('Error creating weekly plan', error);
    // Cleanup if partially inserted
    if (createdOrderIds.length > 0) {
      await Order.deleteMany({ _id: { $in: createdOrderIds } }).catch(() => {});
    }
    res.status(500).json({
      success: false,
      code: 'SERVER_ERROR',
      message: 'Failed to create weekly plan',
      details: error.message
    });
  }
}

// ============================================================================
// CUSTOMER WEEKLY PLANS (Authenticated Customer or Guest Token)
// ============================================================================

export async function getCustomerPlans(req: AuthRequest, res: Response): Promise<void> {
  try {
    let filter: Record<string, any>;
    if (req.customer) {
      filter = { customerId: req.customer.id };
    } else {
      const rawToken = req.headers['x-guest-token'] as string;
      if (!rawToken || !rawToken.trim()) {
        res.status(401).json({
          success: false,
          code: 'MISSING_GUEST_TOKEN',
          message: 'Guest token required'
        });
        return;
      }
      const guestHash = hashGuestToken(rawToken.trim());
      filter = { guestTokenHash: guestHash, customerId: { $exists: false } };
    }

    const plans = await WeeklyPlan.find(filter)
      .sort({ createdAt: -1 })
      .lean();

    res.json({
      success: true,
      plans: plans.map(toCustomerPlanDTO)
    });
  } catch (error: any) {
    res.status(500).json({ success: false, code: 'SERVER_ERROR', message: error.message });
  }
}

export async function getCustomerPlanById(req: AuthRequest, res: Response): Promise<void> {
  try {
    const rawToken = req.headers['x-guest-token'] as string;
    const guestHash = rawToken && rawToken.trim() ? hashGuestToken(rawToken.trim()) : '';

    if (!req.customer && !guestHash) {
      res.status(401).json({
        success: false,
        code: 'MISSING_GUEST_TOKEN',
        message: 'Guest token required'
      });
      return;
    }

    const { id } = req.params;
    const filter = mongoose.Types.ObjectId.isValid(id) ? { _id: id } : { planNumber: id };

    const plan = await WeeklyPlan.findOne(filter).lean();
    if (!plan) {
      res.status(404).json({
        success: false,
        code: 'PLAN_NOT_FOUND',
        message: 'Weekly plan not found'
      });
      return;
    }

    const hasAccess = plan.customerId
      ? req.customer?.id === String(plan.customerId)
      : Boolean(guestHash && plan.guestTokenHash && plan.guestTokenHash === guestHash);

    if (!hasAccess) {
      res.status(403).json({
        success: false,
        code: 'PLAN_ACCESS_DENIED',
        message: 'You are not authorized to view this weekly plan'
      });
      return;
    }

    const orders = await Order.find({ planId: plan._id }).sort({ pickupDate: 1 }).lean();

    res.json({
      success: true,
      plan: toCustomerPlanDTO(plan),
      orders: orders.map(toCustomerOrderDTO)
    });
  } catch (error: any) {
    res.status(500).json({ success: false, code: 'SERVER_ERROR', message: error.message });
  }
}

// ============================================================================
// ADMIN WEEKLY PLANS
// ============================================================================

export async function getAdminPlans(req: Request, res: Response): Promise<void> {
  try {
    const { status, search, page: pageQuery = '1', limit: limitQuery = '10' } = req.query;
    const filter: any = {};

    if (status && typeof status === 'string' && status !== 'ALL') {
      filter.status = status.toUpperCase();
    }

    if (search && typeof search === 'string' && search.trim() !== '') {
      const escaped = search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(escaped, 'i');
      filter.$or = [
        { planNumber: regex },
        { 'customer.name': regex },
        { 'customer.phone': regex }
      ];
    }

    const page = Math.max(1, parseInt(String(pageQuery), 10) || 1);
    const limit = Math.max(1, Math.min(100, parseInt(String(limitQuery), 10) || 10));
    const skip = (page - 1) * limit;

    const [total, plans] = await Promise.all([
      WeeklyPlan.countDocuments(filter),
      WeeklyPlan.find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean()
    ]);

    const totalPages = Math.max(1, Math.ceil(total / limit));

    res.json({
      success: true,
      plans: plans.map((p) => ({
        ...p,
        currency: resolveCurrencyCode(p.currency, LEGACY_DEFAULT_CURRENCY)
      })),
      total,
      page,
      totalPages
    });
  } catch (error: any) {
    res.status(500).json({ success: false, code: 'SERVER_ERROR', message: error.message });
  }
}

export async function getAdminPlanById(req: Request, res: Response): Promise<void> {
  try {
    const { id } = req.params;
    const filter = mongoose.Types.ObjectId.isValid(id) ? { _id: id } : { planNumber: id };

    const plan = await WeeklyPlan.findOne(filter).lean();
    if (!plan) {
      res.status(404).json({
        success: false,
        code: 'PLAN_NOT_FOUND',
        message: 'Weekly plan not found'
      });
      return;
    }

    const orders = await Order.find({ planId: plan._id }).sort({ pickupDate: 1 }).lean();

    res.json({
      success: true,
      plan: {
        ...plan,
        currency: resolveCurrencyCode(plan.currency, LEGACY_DEFAULT_CURRENCY)
      },
      orders: orders.map((o) => ({
        ...o,
        currency: resolveCurrencyCode(o.currency, LEGACY_DEFAULT_CURRENCY)
      }))
    });
  } catch (error: any) {
    res.status(500).json({ success: false, code: 'SERVER_ERROR', message: error.message });
  }
}
