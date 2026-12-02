import mongoose, { Document, Schema } from 'mongoose';
import { normalizeEmail, normalizePhone } from '../utils/normalize.js';

export interface ICustomerDoc extends Document {
  email: string;
  username: string;
  phone: string;
  passwordHash: string;
  tokenVersion: number;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const customerSchema = new Schema<ICustomerDoc>(
  {
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      set: (v: string) => (typeof v === 'string' ? normalizeEmail(v) : v)
    },
    username: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 100
    },
    phone: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      set: (v: string) => (typeof v === 'string' ? normalizePhone(v) : v)
    },
    passwordHash: {
      type: String,
      required: true,
      select: false
    },
    tokenVersion: {
      type: Number,
      default: 0
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true
    }
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret: Record<string, any>) {
        delete ret.passwordHash;
        delete ret.tokenVersion;
        delete ret.__v;
        return ret;
      }
    },
    toObject: {
      transform(_doc, ret: Record<string, any>) {
        delete ret.passwordHash;
        delete ret.tokenVersion;
        delete ret.__v;
        return ret;
      }
    }
  }
);

customerSchema.index({ createdAt: -1 });

export const Customer = mongoose.model<ICustomerDoc>('Customer', customerSchema);
