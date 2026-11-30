import mongoose, { Document, Schema } from 'mongoose';
import { toMinorUnits } from '../utils/currency.js';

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
      min: 0.01
    },
    priceInCents: {
      type: Number,
      required: true,
      min: 1
    },
    currency: {
      type: String,
      default: 'EGP'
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
    this.priceInCents = toMinorUnits(this.price);
  }
  next();
});

export const Meal = mongoose.model<IMealDoc>('Meal', mealSchema);
