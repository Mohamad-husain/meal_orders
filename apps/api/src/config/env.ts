import path from 'path';
import { randomBytes } from 'crypto';
import dotenv from 'dotenv';

dotenv.config();

const NODE_ENV = process.env.NODE_ENV || 'development';
const JWT_SECRET = process.env.JWT_SECRET || (NODE_ENV === 'production' ? '' : randomBytes(32).toString('hex'));

if (NODE_ENV === 'production' && !JWT_SECRET) {
  throw new Error('JWT_SECRET must be set in production.');
}

const configuredBaseUrl = process.env.BASE_URL?.trim().replace(/\/+$/, '');

function resolveAppTimezone(raw?: string): string {
  const candidate = raw?.trim();
  if (!candidate) return 'Asia/Jerusalem';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: candidate });
    return candidate;
  } catch {
    return 'Asia/Jerusalem';
  }
}

export const ENV = {
  PORT: parseInt(process.env.PORT || '5000', 10),
  NODE_ENV,
  MONGODB_URI: process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/meal_orders',
  JWT_SECRET,
  JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN || '7d',
  COOKIE_NAME: 'admin_token',
  CURRENCY: (process.env.CURRENCY || 'KWD').trim().toUpperCase(),
  APP_TIMEZONE: resolveAppTimezone(process.env.APP_TIMEZONE || process.env.TIMEZONE),
  UPLOAD_DIR: process.env.UPLOAD_DIR || path.resolve(process.cwd(), 'uploads'),
  // Base URL is crucial so mobile devices on LAN can resolve images
  BASE_URL: configuredBaseUrl || 'http://localhost:5000',
  CORS_ORIGIN: process.env.CORS_ORIGIN ? process.env.CORS_ORIGIN.split(',').map(origin => origin.trim()).filter(Boolean) : ['http://localhost:5173', 'http://127.0.0.1:5173', 'http://localhost:8081']
};
