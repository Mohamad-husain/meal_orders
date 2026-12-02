import { ICustomerDoc } from '../models/Customer.js';
import { IOrderDoc } from '../models/Order.js';
import { IWeeklyPlanDoc } from '../models/WeeklyPlan.js';
import { resolveCurrencyCode } from './currency.js';

export interface CustomerDTO {
  _id: string;
  id: string;
  email: string;
  username: string;
  phone: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export function toCustomerDTO(doc: ICustomerDoc | Record<string, any>): CustomerDTO {
  const idStr = String(doc._id);
  return {
    _id: idStr,
    id: idStr,
    email: doc.email,
    username: doc.username,
    phone: doc.phone,
    isActive: doc.isActive !== false,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt
  };
}

/**
 * Customer-facing order representation: intentionally excludes `status`,
 * status history, and internal security/idempotency hashes.
 */
export function toCustomerOrderDTO(order: IOrderDoc | Record<string, any>) {
  return {
    _id: String(order._id),
    orderNumber: order.orderNumber,
    customer: {
      name: order.customer?.name || '',
      phone: order.customer?.phone || ''
    },
    items: Array.isArray(order.items) ? order.items : [],
    total: order.total,
    currency: resolveCurrencyCode(order.currency),
    notes: order.notes || '',
    isScheduled: Boolean(order.isScheduled),
    pickupDate: order.pickupDate,
    planId: order.planId ? String(order.planId) : undefined,
    planNumber: order.planNumber,
    customerId: order.customerId ? String(order.customerId) : undefined,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt
  };
}

/**
 * Customer-facing weekly plan representation: intentionally excludes `status`
 * at both the plan and day levels.
 */
export function toCustomerPlanDTO(plan: IWeeklyPlanDoc | Record<string, any>) {
  return {
    _id: String(plan._id),
    planNumber: plan.planNumber,
    customer: {
      name: plan.customer?.name || '',
      phone: plan.customer?.phone || ''
    },
    startDate: plan.startDate,
    endDate: plan.endDate,
    days: Array.isArray(plan.days)
      ? plan.days.map((d: any) => ({
          pickupDate: d.pickupDate,
          orderId: String(d.orderId),
          orderNumber: d.orderNumber,
          dayTotal: d.dayTotal,
          dayTotalInCents: d.dayTotalInCents,
          itemCount: d.itemCount
        }))
      : [],
    total: plan.total,
    totalInCents: plan.totalInCents,
    currency: resolveCurrencyCode(plan.currency),
    customerId: plan.customerId ? String(plan.customerId) : undefined,
    createdAt: plan.createdAt,
    updatedAt: plan.updatedAt
  };
}
