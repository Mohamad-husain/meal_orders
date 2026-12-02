import mongoose, { Document, Schema } from 'mongoose';
import { OrderStatus } from '../types/index.js';

export interface IOrderItemDoc {
  mealId: mongoose.Types.ObjectId;
  name: {
    en: string;
    ar?: string;
  };
  unitPrice: number;
  unitPriceInCents: number;
  quantity: number;
  subtotalInCents: number;
}

export interface IOrderDoc extends Document {
  orderNumber: string;
  customer: {
    name: string;
    phone: string;
  };
  items: IOrderItemDoc[];
  total: number;
  totalInCents: number;
  currency: string;
  notes?: string;
  status: OrderStatus;
  idempotencyKey?: string;
  idempotencyHash?: string;
  guestTokenHash?: string;
  customerId?: mongoose.Types.ObjectId;
  planId?: mongoose.Types.ObjectId;
  planNumber?: string;
  pickupDate?: string;
  isScheduled?: boolean;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

const orderItemSchema = new Schema<IOrderItemDoc>(
  {
    mealId: {
      type: Schema.Types.ObjectId,
      ref: 'Meal',
      required: true
    },
    name: {
      en: { type: String, required: true },
      ar: { type: String, default: '' }
    },
    unitPrice: {
      type: Number,
      required: true,
      min: 0.001
    },
    unitPriceInCents: {
      type: Number,
      required: true,
      min: 1
    },
    quantity: {
      type: Number,
      required: true,
      min: 1
    },
    subtotalInCents: {
      type: Number,
      required: true,
      min: 1
    }
  },
  { _id: false }
);

const orderSchema = new Schema<IOrderDoc>(
  {
    orderNumber: {
      type: String,
      required: true,
      unique: true,
      index: true
    },
    customer: {
      name: { type: String, required: true, trim: true },
      phone: { type: String, required: true, trim: true }
    },
    items: {
      type: [orderItemSchema],
      required: true,
      validate: [(val: IOrderItemDoc[]) => val.length > 0, 'Order must contain at least one item']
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
    notes: {
      type: String,
      trim: true,
      default: ''
    },
    status: {
      type: String,
      enum: ['NEW', 'PREPARING', 'READY', 'COMPLETED', 'CANCELLED'],
      default: 'NEW',
      index: true
    },
    idempotencyKey: {
      type: String,
      sparse: true,
      index: true
    },
    idempotencyHash: {
      type: String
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
    planId: {
      type: Schema.Types.ObjectId,
      ref: 'WeeklyPlan',
      sparse: true,
      index: true
    },
    planNumber: {
      type: String,
      sparse: true,
      index: true
    },
    pickupDate: {
      type: String,
      sparse: true,
      index: true
    },
    isScheduled: {
      type: Boolean,
      default: false,
      index: true
    },
    version: {
      type: Number,
      default: 0
    }
  },
  {
    timestamps: true
  }
);

orderSchema.index({ createdAt: -1 });
orderSchema.index({ createdAt: -1, status: 1 });
orderSchema.index({ status: 1, createdAt: -1 });
orderSchema.index({ customerId: 1, createdAt: -1 });

export const Order = mongoose.model<IOrderDoc>('Order', orderSchema);
