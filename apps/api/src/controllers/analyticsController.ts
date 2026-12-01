import { Request, Response } from 'express';
import { Order } from '../models/Order.js';
import { calculateDateRange, getDateStringInTimezone } from '../utils/dateRange.js';
import { toMajorUnits } from '../utils/currency.js';
import { ENV } from '../config/env.js';
import { logSafeError } from '../utils/safeLogger.js';

export async function getOverviewAnalytics(req: Request, res: Response): Promise<void> {
  try {
    const {
      period = 'today',
      startDate: customStart,
      endDate: customEnd,
      timezone = 'Asia/Jerusalem'
    } = req.query;

    const range = calculateDateRange(
      typeof period === 'string' ? period : 'today',
      typeof customStart === 'string' ? customStart : undefined,
      typeof customEnd === 'string' ? customEnd : undefined,
      typeof timezone === 'string' ? timezone : 'Asia/Jerusalem'
    );

    // 1. Live metric: New Orders Now (all-time NEW status needing action)
    const newOrdersCount = await Order.countDocuments({ status: 'NEW' });

    // 2. Orders in period query filter
    const periodFilter = {
      createdAt: {
        $gte: range.startDate,
        $lt: range.endDate
      }
    };

    // Aggregate status counts & completed order value in period
    const statusStats = await Order.aggregate([
      { $match: periodFilter },
      {
        $group: {
          _id: '$status',
          count: { $sum: 1 },
          totalValueInCents: {
            $sum: {
              $cond: [{ $eq: ['$status', 'COMPLETED'] }, '$totalInCents', 0]
            }
          }
        }
      }
    ]);

    const statusMap: Record<string, number> = {
      NEW: 0,
      PREPARING: 0,
      READY: 0,
      COMPLETED: 0,
      CANCELLED: 0
    };

    let completedOrdersValueInCents = 0;
    let totalOrdersInPeriod = 0;

    for (const stat of statusStats) {
      const status = stat._id as string;
      const count = stat.count as number;
      if (statusMap[status] !== undefined) {
        statusMap[status] = count;
      }
      totalOrdersInPeriod += count;
      if (status === 'COMPLETED') {
        completedOrdersValueInCents = stat.totalValueInCents || 0;
      }
    }

    const completedOrders = statusMap.COMPLETED;
    const cancelledOrders = statusMap.CANCELLED;
    const avgCompletedOrderValueInCents = completedOrders > 0
      ? Math.round(completedOrdersValueInCents / completedOrders)
      : 0;

    // Aggregate completed orders by currency (supporting historical ILS and new EGP)
    const currencyTotalsAgg = await Order.aggregate([
      {
        $match: {
          ...periodFilter,
          status: 'COMPLETED'
        }
      },
      {
        $group: {
          _id: { $ifNull: ['$currency', ENV.CURRENCY] },
          totalValueInCents: { $sum: '$totalInCents' },
          count: { $sum: 1 }
        }
      }
    ]);

    const totalsByCurrency: Record<string, { total: number; totalInCents: number; count: number }> = {};
    for (const item of currencyTotalsAgg) {
      const cur = item._id || ENV.CURRENCY;
      totalsByCurrency[cur] = {
        total: toMajorUnits(item.totalValueInCents || 0),
        totalInCents: item.totalValueInCents || 0,
        count: item.count || 0
      };
    }

    const statusBreakdown = [
      { status: 'NEW', count: statusMap.NEW, percentage: totalOrdersInPeriod > 0 ? Math.round((statusMap.NEW / totalOrdersInPeriod) * 100) : 0 },
      { status: 'PREPARING', count: statusMap.PREPARING, percentage: totalOrdersInPeriod > 0 ? Math.round((statusMap.PREPARING / totalOrdersInPeriod) * 100) : 0 },
      { status: 'READY', count: statusMap.READY, percentage: totalOrdersInPeriod > 0 ? Math.round((statusMap.READY / totalOrdersInPeriod) * 100) : 0 },
      { status: 'COMPLETED', count: statusMap.COMPLETED, percentage: totalOrdersInPeriod > 0 ? Math.round((statusMap.COMPLETED / totalOrdersInPeriod) * 100) : 0 },
      { status: 'CANCELLED', count: statusMap.CANCELLED, percentage: totalOrdersInPeriod > 0 ? Math.round((statusMap.CANCELLED / totalOrdersInPeriod) * 100) : 0 }
    ];

    // 3. Order volume time series (zero-filled)
    // Fetch orders in period with createdAt and status
    const periodOrders = await Order.find(
      periodFilter,
      { createdAt: 1, status: 1, totalInCents: 1 }
    ).lean();

    let volumeBuckets: Array<{
      key: string;
      label: string;
      count: number;
      completedCount: number;
      completedValue: number;
    }> = [];

    if (range.isSingleDay) {
      // 24 hourly buckets: 00:00 to 23:00
      const hourlyData: Record<number, { count: number; completedCount: number; completedValueInCents: number }> = {};
      for (let h = 0; h < 24; h++) {
        hourlyData[h] = { count: 0, completedCount: 0, completedValueInCents: 0 };
      }

      // Group orders by hour in the specified timezone
      const hourFormatter = new Intl.DateTimeFormat('en-US', {
        timeZone: range.timezone,
        hour: 'numeric',
        hour12: false
      });

      for (const ord of periodOrders) {
        const hourStr = hourFormatter.format(ord.createdAt);
        const hour = parseInt(hourStr, 10) % 24;
        if (hourlyData[hour]) {
          hourlyData[hour].count += 1;
          if (ord.status === 'COMPLETED') {
            hourlyData[hour].completedCount += 1;
            hourlyData[hour].completedValueInCents += (ord.totalInCents || 0);
          }
        }
      }

      volumeBuckets = Array.from({ length: 24 }, (_, h) => {
        const hourStr = h.toString().padStart(2, '0') + ':00';
        return {
          key: hourStr,
          label: hourStr,
          count: hourlyData[h].count,
          completedCount: hourlyData[h].completedCount,
          completedValue: toMajorUnits(hourlyData[h].completedValueInCents)
        };
      });
    } else {
      // Multi-day buckets: daily
      // Generate all days in the range
      const dayMap: Record<string, { count: number; completedCount: number; completedValueInCents: number }> = {};
      
      const cur = new Date(range.startDate);
      while (cur < range.endDate) {
        const dateKey = getDateStringInTimezone(cur, range.timezone);
        if (!dayMap[dateKey]) {
          dayMap[dateKey] = { count: 0, completedCount: 0, completedValueInCents: 0 };
        }
        // Advance by 24 hours
        cur.setTime(cur.getTime() + 24 * 60 * 60 * 1000);
      }

      for (const ord of periodOrders) {
        const dateKey = getDateStringInTimezone(ord.createdAt, range.timezone);
        if (dayMap[dateKey]) {
          dayMap[dateKey].count += 1;
          if (ord.status === 'COMPLETED') {
            dayMap[dateKey].completedCount += 1;
            dayMap[dateKey].completedValueInCents += (ord.totalInCents || 0);
          }
        }
      }

      volumeBuckets = Object.keys(dayMap).sort().map(dateKey => ({
        key: dateKey,
        label: dateKey,
        count: dayMap[dateKey].count,
        completedCount: dayMap[dateKey].completedCount,
        completedValue: toMajorUnits(dayMap[dateKey].completedValueInCents)
      }));
    }

    // 4. Top 5 ordered meals (by quantity inside completed orders in period)
    const topMealsAgg = await Order.aggregate([
      {
        $match: {
          ...periodFilter,
          status: 'COMPLETED'
        }
      },
      { $unwind: '$items' },
      {
        $group: {
          _id: '$items.mealId',
          name: { $first: '$items.name' },
          totalQuantity: { $sum: '$items.quantity' },
          totalSalesInCents: { $sum: '$items.subtotalInCents' }
        }
      },
      { $sort: { totalQuantity: -1 } },
      { $limit: 5 }
    ]);

    const topMeals = topMealsAgg.map(meal => ({
      mealId: meal._id,
      name: meal.name,
      totalQuantity: meal.totalQuantity,
      totalSales: toMajorUnits(meal.totalSalesInCents || 0)
    }));

    // 5. Recent 5 orders overall
    const recentOrders = await Order.find()
      .sort({ createdAt: -1 })
      .limit(5)
      .lean();

    res.json({
      success: true,
      currency: ENV.CURRENCY,
      range: {
        period: typeof period === 'string' ? period : 'today',
        startDate: range.startDate.toISOString(),
        endDate: range.endDate.toISOString(),
        isSingleDay: range.isSingleDay,
        timezone: range.timezone
      },
      metrics: {
        newOrdersNow: newOrdersCount,
        totalOrdersInPeriod,
        completedOrders,
        cancelledOrders,
        completedOrdersValue: toMajorUnits(completedOrdersValueInCents),
        completedOrdersValueInCents,
        avgCompletedOrderValue: completedOrders > 0 ? toMajorUnits(avgCompletedOrderValueInCents) : null,
        totalsByCurrency
      },
      statusBreakdown,
      orderVolume: volumeBuckets,
      topMeals,
      recentOrders: recentOrders.map(o => ({
        _id: o._id,
        orderNumber: o.orderNumber,
        customer: o.customer,
        status: o.status,
        total: o.total,
        itemCount: o.items ? o.items.reduce((s: number, i: any) => s + i.quantity, 0) : 0,
        createdAt: o.createdAt
      }))
    });
  } catch (error: any) {
    logSafeError('Analytics request failed', error);
    res.status(500).json({
      success: false,
      code: 'ANALYTICS_ERROR',
      message: 'Failed to compute overview analytics',
      details: error.message
    });
  }
}
