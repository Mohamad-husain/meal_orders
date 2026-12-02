import mongoose, { Document, Schema } from 'mongoose';
import { OrderStatus } from '../types/index.js';

export interface IWeeklyPlanDay {
  pickupDate: string; // YYYY-MM-DD
  orderId: mongoose.Types.ObjectId;
  orderNumber: string;
  dayTotal: number;
  dayTotalInCents: number;
  itemCount: number;
  status: OrderStatus;
}

export interface IWeeklyPlanDoc extends Document {
  planNumber: string;
  guestTokenHash?: string;
  customerId?: mongoose.Types.ObjectId;
  customer: {
    name: string;
    phone: string;
  };
  startDate: string;
  endDate: string;
  days: IWeeklyPlanDay[];
  total: number;
  totalInCents: number;
  currency: string;
  status: 'ACTIVE' | 'COMPLETED' | 'CANCELLED';
  idempotencyKey?: string;
  idempotencyHash?: string;
  createdAt: Date;
  updatedAt: Date;
}

const weeklyPlanDaySchema = new Schema<IWeeklyPlanDay>(
  {
    pickupDate: { type: String, required: true },
    orderId: { type: Schema.Types.ObjectId, ref: 'Order', required: true },
    orderNumber: { type: String, required: true },
    dayTotal: { type: Number, required: true },
    dayTotalInCents: { type: Number, required: true },
    itemCount: { type: Number, required: true },
    status: {
      type: String,
      enum: ['NEW', 'PREPARING', 'READY', 'COMPLETED', 'CANCELLED'],
      default: 'NEW'
    }
  },
  { _id: false }
);

const weeklyPlanSchema = new Schema<IWeeklyPlanDoc>(
  {
    planNumber: {
      type: String,
      required: true,
      unique: true,
      index: true
    },
    guestTokenHash: {
      type: String,
      sparse: true,
      index: true
    },
    customerId: {
      type: Schema.Types.ObjectId,
      ref: 'Customer',
      sparse: true,
      index: true
    },
    customer: {
      name: { type: String, required: true, trim: true },
      phone: { type: String, required: true, trim: true }
    },
    startDate: { type: String, required: true },
    endDate: { type: String, required: true },
    days: {
      type: [weeklyPlanDaySchema],
      required: true,
      validate: [(val: IWeeklyPlanDay[]) => val.length > 0, 'Plan must contain at least one day']
    },
    total: {
      type: Number,
      required: true,
      min: 0.001
    },
    totalInCents: {
      type: Number,
      required: true,
      min: 1
    },
    currency: {
      type: String,
      required: true,
      default: 'EGP'
    },
    status: {
      type: String,
      enum: ['ACTIVE', 'COMPLETED', 'CANCELLED'],
      default: 'ACTIVE',
      index: true
    },
    idempotencyKey: {
      type: String,
      sparse: true,
      index: true
    },
    idempotencyHash: {
      type: String
    }
  },
  {
    timestamps: true
  }
);

weeklyPlanSchema.index({ createdAt: -1 });

export const WeeklyPlan = mongoose.model<IWeeklyPlanDoc>('WeeklyPlan', weeklyPlanSchema);
