import path from 'path';
import mongoose from 'mongoose';
import { ENV } from '../config/env.js';
import { LEGACY_DEFAULT_CURRENCY } from '../utils/currency.js';
import { Meal } from '../models/Meal.js';
import { Order } from '../models/Order.js';
import { WeeklyPlan } from '../models/WeeklyPlan.js';
import { Notification } from '../models/Notification.js';

export interface LegacyCurrencyReport {
  dryRun: boolean;
  legacyCurrency: string;
  targetCurrency: string;
  missingCurrencyCounts: {
    meals: number;
    orders: number;
    weeklyPlans: number;
    notifications: number;
  };
  modifiedCounts: {
    meals: number;
    orders: number;
    weeklyPlans: number;
    notifications: number;
  };
  mealsAwaitingKdPricing: number;
}

const MISSING_CURRENCY_FILTER = {
  $or: [{ currency: { $exists: false } }, { currency: null }, { currency: '' }]
};

/**
 * Safely audits and backfills legacy records whose `currency` field is missing on disk.
 * Never alters stored prices, totals, or minor-unit fields, and never converts EGP to KWD.
 */
export async function backfillLegacyCurrency(options?: {
  dryRun?: boolean;
  legacyCurrency?: string;
  targetCurrency?: string;
}): Promise<LegacyCurrencyReport> {
  const dryRun = options?.dryRun ?? true;
  const legacyCurrency = (options?.legacyCurrency || LEGACY_DEFAULT_CURRENCY).trim().toUpperCase();
  const targetCurrency = (options?.targetCurrency || ENV.CURRENCY || 'KWD').trim().toUpperCase();

  const [mealsMissing, ordersMissing, plansMissing, notificationsMissing] = await Promise.all([
    Meal.collection.countDocuments(MISSING_CURRENCY_FILTER),
    Order.collection.countDocuments(MISSING_CURRENCY_FILTER),
    WeeklyPlan.collection.countDocuments(MISSING_CURRENCY_FILTER),
    Notification.collection.countDocuments(MISSING_CURRENCY_FILTER)
  ]);

  let mealsModified = 0;
  let ordersModified = 0;
  let plansModified = 0;
  let notificationsModified = 0;

  if (!dryRun) {
    const [mRes, oRes, pRes, nRes] = await Promise.all([
      Meal.collection.updateMany(MISSING_CURRENCY_FILTER, { $set: { currency: legacyCurrency } }),
      Order.collection.updateMany(MISSING_CURRENCY_FILTER, { $set: { currency: legacyCurrency } }),
      WeeklyPlan.collection.updateMany(MISSING_CURRENCY_FILTER, { $set: { currency: legacyCurrency } }),
      Notification.collection.updateMany(MISSING_CURRENCY_FILTER, { $set: { currency: legacyCurrency } })
    ]);

    mealsModified = mRes.modifiedCount;
    ordersModified = oRes.modifiedCount;
    plansModified = pRes.modifiedCount;
    notificationsModified = nRes.modifiedCount;
  }

  const mealsAwaitingKdPricing = await Meal.collection.countDocuments({
    currency: { $ne: targetCurrency }
  });

  return {
    dryRun,
    legacyCurrency,
    targetCurrency,
    missingCurrencyCounts: {
      meals: mealsMissing,
      orders: ordersMissing,
      weeklyPlans: plansMissing,
      notifications: notificationsMissing
    },
    modifiedCounts: {
      meals: mealsModified,
      orders: ordersModified,
      weeklyPlans: plansModified,
      notifications: notificationsModified
    },
    mealsAwaitingKdPricing
  };
}

async function runCli() {
  const args = process.argv.slice(2);
  const dryRun = !args.includes('--apply');
  const legacyArg = args.find((a) => a.startsWith('--legacy-currency='));
  const legacyCurrency = legacyArg ? legacyArg.split('=')[1] : LEGACY_DEFAULT_CURRENCY;

  await mongoose.connect(ENV.MONGODB_URI);
  try {
    const report = await backfillLegacyCurrency({ dryRun, legacyCurrency });
    console.log(JSON.stringify(report, null, 2));
  } finally {
    await mongoose.disconnect();
  }
}

const entryArg = typeof process.argv[1] === 'string' ? path.basename(process.argv[1]) : '';
const isDirectExecution = /^backfill-legacy-currency\.(ts|js|mjs|cjs)$/.test(entryArg);

if (isDirectExecution) {
  runCli()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('Migration failed:', err?.message || err);
      process.exit(1);
    });
}
