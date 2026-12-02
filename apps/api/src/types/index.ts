import { Request } from 'express';

export type OrderStatus = 'NEW' | 'PREPARING' | 'READY' | 'COMPLETED' | 'CANCELLED';

export interface LocalizedString {
  en: string;
  ar?: string;
}

export interface IAdmin {
  _id: string;
  email: string;
  passwordHash: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface IMeal {
  _id: string;
  name: LocalizedString;
  description?: LocalizedString;
  image: string; // Relative path or URL e.g. /uploads/meal-123.jpg
  price: number; // Stored in major currency units, e.g. 35.00
  priceInCents: number; // Stored in minor units (e.g. 3500) to avoid float calculation issues
  isAvailable: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface IOrderItem {
  mealId: string;
  name: LocalizedString;
  unitPrice: number;
  unitPriceInCents: number;
  quantity: number;
  subtotalInCents: number;
}

export interface IOrder {
  _id: string;
  orderNumber: string;
  customer: {
    name: string;
    phone: string;
  };
  items: IOrderItem[];
  total: number;
  totalInCents: number;
  currency: string;
  notes?: string;
  status: OrderStatus;
  idempotencyKey?: string;
  idempotencyHash?: string;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface AuthRequest extends Request {
  admin?: {
    id: string;
    email: string;
  };
  customer?: {
    id: string;
    email: string;
    username: string;
    phone: string;
  };
}
