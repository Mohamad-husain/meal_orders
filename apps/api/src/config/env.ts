import path from 'path';
import dotenv from 'dotenv';

dotenv.config();

export const ENV = {
  PORT: parseInt(process.env.PORT || '5000', 10),
  NODE_ENV: process.env.NODE_ENV || 'development',
  MONGODB_URI: process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/meal_orders',
  JWT_SECRET: process.env.JWT_SECRET || 'meal_orders_super_secret_jwt_key_change_in_production_123!',
  JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN || '7d',
  COOKIE_NAME: 'admin_token',
  CURRENCY: process.env.CURRENCY || 'EGP',
  UPLOAD_DIR: process.env.UPLOAD_DIR || path.resolve(process.cwd(), 'uploads'),
  // Base URL is crucial so mobile devices on LAN can resolve images
  BASE_URL: process.env.BASE_URL || 'http://localhost:5000',
  CORS_ORIGIN: process.env.CORS_ORIGIN ? process.env.CORS_ORIGIN.split(',') : ['http://localhost:5173', 'http://127.0.0.1:5173', 'http://localhost:8081']
};
