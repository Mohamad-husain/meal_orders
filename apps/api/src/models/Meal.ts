import mongoose, { Document, Schema } from 'mongoose';
import { ENV } from '../config/env.js';
import { resolveCurrencyCode, toMajorUnits, toMinorUnits } from '../utils/currency.js';

export interface IMealDoc extends Document {
  name: {
    en: string;
    ar?: string;
  };
  description?: {
    en?: string;
    ar?: string;
  };
  image: string;
  price: number;
  priceInCents: number;
  currency: string;
  isAvailable: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const mealSchema = new Schema<IMealDoc>(
  {
    name: {
      en: { type: String, required: true, trim: true },
      ar: { type: String, trim: true, default: '' }
    },
    description: {
      en: { type: String, trim: true, default: '' },
      ar: { type: String, trim: true, default: '' }
    },
    image: {
      type: String,
      required: true,
      trim: true
    },
    price: {
      type: Number,
      required: true,
      min: 0.001
    },
    priceInCents: {
      type: Number,
      required: true,
      min: 1
    },
    currency: {
      type: String,
      default: () => ENV.CURRENCY
    },
    isAvailable: {
      type: Boolean,
      default: true,
      index: true
    }
  },
  {
    timestamps: true
  }
);

mealSchema.pre('validate', function (next) {
  if (this.price !== undefined) {
    const curr = resolveCurrencyCode(this.currency, ENV.CURRENCY);
    this.currency = curr;
    this.priceInCents = toMinorUnits(this.price, curr);
    this.price = toMajorUnits(this.priceInCents, curr);
  }
  next();
});

export const Meal = mongoose.model<IMealDoc>('Meal', mealSchema);
