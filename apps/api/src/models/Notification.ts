import mongoose, { Document, Schema } from 'mongoose';

export type NotificationType = 'NEW_ORDER' | 'ORDER_STATUS_CHANGED' | 'NEW_PLAN';
export type RecipientType = 'ADMIN' | 'GUEST';

export interface IAdminReadRecord {
  adminId: mongoose.Types.ObjectId;
  readAt: Date;
}

export interface INotificationDoc extends Document {
  eventKey: string;
  type: NotificationType;
  orderId?: mongoose.Types.ObjectId;
  orderNumber?: string;
  planId?: mongoose.Types.ObjectId;
  planNumber?: string;
  daysCount?: number;
  pickupDate?: string;
  targetStatus: string;
  total?: number;
  currency?: string;
  eventTime: Date;
  recipientType: RecipientType;
  recipientHash: string; // 'ADMIN' or guestTokenHash
  readBy: IAdminReadRecord[];
  isRead: boolean; // For GUEST
  readAt?: Date; // For GUEST
  createdAt: Date;
  updatedAt: Date;
}

const notificationSchema = new Schema<INotificationDoc>(
  {
    eventKey: {
      type: String,
      required: true,
      index: true
    },
    type: {
      type: String,
      enum: ['NEW_ORDER', 'ORDER_STATUS_CHANGED', 'NEW_PLAN'],
      required: true
    },
    orderId: {
      type: Schema.Types.ObjectId,
      ref: 'Order',
      index: true
    },
    orderNumber: {
      type: String,
      index: true
    },
    planId: {
      type: Schema.Types.ObjectId,
      ref: 'WeeklyPlan',
      index: true
    },
    planNumber: {
      type: String,
      index: true
    },
    daysCount: {
      type: Number
    },
    pickupDate: {
      type: String
    },
    targetStatus: {
      type: String,
      required: true
    },
    total: {
      type: Number
    },
    currency: {
      type: String,
      default: 'EGP'
    },
    eventTime: {
      type: Date,
      default: Date.now,
      required: true
    },
    recipientType: {
      type: String,
      enum: ['ADMIN', 'GUEST'],
      required: true,
      index: true
    },
    recipientHash: {
      type: String,
      required: true,
      index: true
    },
    readBy: [
      {
        adminId: {
          type: Schema.Types.ObjectId,
          ref: 'Admin',
          required: true
        },
        readAt: {
          type: Date,
          default: Date.now
        }
      }
    ],
    isRead: {
      type: Boolean,
      default: false
    },
    readAt: {
      type: Date
    }
  },
  {
    timestamps: true
  }
);

// Unique compound index for robust atomic deduplication:
// Exactly 1 notification per event per recipient!
notificationSchema.index(
  { eventKey: 1, recipientType: 1, recipientHash: 1 },
  { unique: true }
);

// Fast queries by recipient and recency
notificationSchema.index({ recipientType: 1, recipientHash: 1, createdAt: -1 });
notificationSchema.index({ recipientType: 1, recipientHash: 1, isRead: 1 });
notificationSchema.index({ recipientType: 1, recipientHash: 1, 'readBy.adminId': 1 });

export const Notification = mongoose.model<INotificationDoc>('Notification', notificationSchema);
