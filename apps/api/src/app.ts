import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import path from 'path';
import { ENV } from './config/env.js';
import { requireAdmin, requireCustomer, optionalCustomer } from './middleware/auth.js';
import { uploadMealImage } from './middleware/upload.js';
import { loginLimiter, orderLimiter } from './middleware/rateLimiter.js';
import * as authController from './controllers/adminAuthController.js';
import * as customerAuthController from './controllers/customerAuthController.js';
import * as adminUsersController from './controllers/adminUsersController.js';
import * as mealController from './controllers/mealController.js';
import * as orderController from './controllers/orderController.js';
import * as analyticsController from './controllers/analyticsController.js';
import * as notificationController from './controllers/notificationController.js';
import * as planController from './controllers/planController.js';

const asyncHandler =
  (fn: (req: Request, res: Response, next: NextFunction) => Promise<any>) =>
  (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };

export const app = express();

function isLocalDevelopmentOrigin(origin: string): boolean {
  try {
    const url = new URL(origin);
    if (url.protocol !== 'http:') return false;

    const hostname = url.hostname.toLowerCase();
    if (hostname === 'localhost' || hostname.endsWith('.localhost') || hostname === '127.0.0.1' || hostname === '[::1]') {
      return true;
    }

    // Expo Go and local web previews use the computer's private LAN address.
    const octets = hostname.split('.').map(Number);
    if (octets.length !== 4 || octets.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) {
      return false;
    }

    return octets[0] === 10
      || (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31)
      || (octets[0] === 192 && octets[1] === 168);
  } catch {
    return false;
  }
}

// Trust proxy for rate limiters behind reverse proxies or expo dev servers
app.set('trust proxy', 1);

// Middleware
app.use(cors({
  origin: (origin, callback) => {
    // Allow requests with no origin (like mobile apps, curl, postman)
    if (!origin) return callback(null, true);
    // In development or if listed in allowed origins, allow
    if (
      ENV.NODE_ENV !== 'production'
      || ENV.CORS_ORIGIN.includes(origin)
      || isLocalDevelopmentOrigin(origin)
    ) {
      return callback(null, true);
    }
    return callback(new Error('Not allowed by CORS'));
  },
  credentials: true
}));

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

// Static uploads directory
app.use('/uploads', express.static(ENV.UPLOAD_DIR));

// Health check
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    currency: ENV.CURRENCY,
    timezone: ENV.APP_TIMEZONE
  });
});

// Preserved original template endpoint
app.get('/api/users', (_req: Request, res: Response) => {
  res.json([
    { id: 1, name: 'Mohammad' },
    { id: 2, name: 'Ahmad' }
  ]);
});

// Public Meals
app.get('/api/meals', mealController.getPublicMeals);
app.get('/api/meals/:id', mealController.getPublicMealById);

// Customer Auth
app.post('/api/customer/auth/register', loginLimiter, asyncHandler(customerAuthController.register));
app.post('/api/customer/auth/login', loginLimiter, asyncHandler(customerAuthController.login));
app.post('/api/customer/auth/logout', asyncHandler(customerAuthController.logout));
app.get('/api/customer/auth/me', requireCustomer, asyncHandler(customerAuthController.getMe));

// Authenticated Customer Orders (Rate-limited; rejects unauthenticated / guest requests)
app.post('/api/orders', orderLimiter, requireCustomer, asyncHandler(orderController.createOrder));
app.get('/api/customer/orders', requireCustomer, asyncHandler(customerAuthController.getMyOrders));

// Weekly Plans (Rate-limited creation requires authenticated customer; legacy read supports guest token or customer)
app.post('/api/plans', orderLimiter, requireCustomer, asyncHandler(planController.createWeeklyPlan));
app.get('/api/customer/plans', optionalCustomer, asyncHandler(planController.getCustomerPlans));
app.get('/api/customer/plans/:id', optionalCustomer, asyncHandler(planController.getCustomerPlanById));

// Admin Auth (Rate-limited login)
app.post('/api/admin/auth/login', loginLimiter, authController.login);
app.post('/api/admin/auth/logout', authController.logout);
app.get('/api/admin/auth/me', requireAdmin, authController.getMe);

// Admin Meals (Protected)
app.get('/api/admin/meals', requireAdmin, mealController.getAdminMeals);
app.post(
  '/api/admin/meals',
  requireAdmin,
  uploadMealImage.single('image'),
  mealController.createAdminMeal
);
app.patch(
  '/api/admin/meals/:id',
  requireAdmin,
  uploadMealImage.single('image'),
  mealController.updateAdminMeal
);
app.delete(
  '/api/admin/meals/:id',
  requireAdmin,
  asyncHandler(mealController.deleteAdminMeal)
);

// Admin Orders (Protected) - /export must precede /:id
app.get('/api/admin/orders/export', requireAdmin, asyncHandler(orderController.exportAdminOrders));
app.get('/api/admin/orders', requireAdmin, orderController.getAdminOrders);
app.get('/api/admin/orders/:id', requireAdmin, orderController.getAdminOrderById);
app.patch('/api/admin/orders/:id/status', requireAdmin, orderController.updateOrderStatus);

// Admin Users Management (Protected)
app.get('/api/admin/users', requireAdmin, asyncHandler(adminUsersController.getAdminUsers));
app.get('/api/admin/users/:id', requireAdmin, asyncHandler(adminUsersController.getAdminUserById));
app.patch('/api/admin/users/:id', requireAdmin, asyncHandler(adminUsersController.updateAdminUser));
app.patch('/api/admin/users/:id/password', requireAdmin, asyncHandler(adminUsersController.updateAdminUserPassword));
app.patch('/api/admin/users/:id/status', requireAdmin, asyncHandler(adminUsersController.updateAdminUserStatus));

// Admin Weekly Plans (Protected)
app.get('/api/admin/plans', requireAdmin, planController.getAdminPlans);
app.get('/api/admin/plans/:id', requireAdmin, planController.getAdminPlanById);

// Admin Analytics (Protected)
app.get('/api/admin/analytics/overview', requireAdmin, analyticsController.getOverviewAnalytics);

// Admin Notifications (Protected)
app.get('/api/admin/notifications', requireAdmin, notificationController.getAdminNotifications);
app.get('/api/admin/notifications/unread-count', requireAdmin, notificationController.getAdminUnreadCount);
app.patch('/api/admin/notifications/:id/read', requireAdmin, notificationController.markAdminNotificationRead);
app.post('/api/admin/notifications/mark-all-read', requireAdmin, notificationController.markAllAdminNotificationsRead);

// Customer Notifications & Protected Order Details
app.get('/api/customer/notifications', notificationController.getCustomerNotifications);
app.get('/api/customer/notifications/unread-count', notificationController.getCustomerUnreadCount);
app.patch('/api/customer/notifications/:id/read', notificationController.markCustomerNotificationRead);
app.post('/api/customer/notifications/mark-all-read', notificationController.markAllCustomerNotificationsRead);
app.get('/api/customer/orders/:id', optionalCustomer, asyncHandler(notificationController.getCustomerOrderDetails));

// Global Error Handler
app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
  if (err?.message === 'INVALID_FILE_TYPE') {
    res.status(400).json({
      success: false,
      code: 'INVALID_FILE_TYPE',
      message: 'Only JPEG, PNG, and WebP images are allowed'
    });
    return;
  }
  if (err?.code === 'LIMIT_FILE_SIZE') {
    res.status(400).json({
      success: false,
      code: 'FILE_TOO_LARGE',
      message: 'Image size must be less than 5MB'
    });
    return;
  }
  
  // Clean error response (never leak internal trace or customer sensitive data)
  res.status(500).json({
    success: false,
    code: 'INTERNAL_SERVER_ERROR',
    message: 'An unexpected error occurred'
  });
});
