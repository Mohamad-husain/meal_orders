import { Request, Response } from 'express';
import mongoose from 'mongoose';
import { Notification } from '../models/Notification.js';
import { Order } from '../models/Order.js';
import { hashGuestToken } from '../utils/guestToken.js';
import { logSafeError } from '../utils/safeLogger.js';
import { AuthRequest } from '../types/index.js';
import { toCustomerOrderDTO } from '../utils/customerDto.js';
import { LEGACY_DEFAULT_CURRENCY, resolveCurrencyCode } from '../utils/currency.js';

// ============================================================================
// ADMIN NOTIFICATIONS
// ============================================================================

export async function getAdminNotifications(req: Request, res: Response): Promise<void> {
  try {
    const adminId = (req as any).admin?.id || (req as any).admin?._id;
    if (!adminId) {
      res.status(401).json({ success: false, code: 'UNAUTHORIZED', message: 'Admin authentication required' });
      return;
    }

    const { status = 'all', page: pageQuery = '1', limit: limitQuery = '20' } = req.query;

    const filter: any = {
      recipientType: 'ADMIN',
      recipientHash: 'ADMIN'
    };

    if (status === 'unread') {
      filter['readBy.adminId'] = { $ne: adminId };
    }

    const page = Math.max(1, parseInt(String(pageQuery), 10) || 1);
    const limit = Math.max(1, Math.min(100, parseInt(String(limitQuery), 10) || 20));
    const skip = (page - 1) * limit;

    const [total, unreadCount, rawNotifications] = await Promise.all([
      Notification.countDocuments(filter),
      Notification.countDocuments({
        recipientType: 'ADMIN',
        recipientHash: 'ADMIN',
        'readBy.adminId': { $ne: adminId }
      }),
      Notification.find(filter)
        .sort({ eventTime: -1, createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean()
    ]);

    const totalPages = Math.max(1, Math.ceil(total / limit));

    const notifications = rawNotifications.map((n) => {
      const readRecord = n.readBy?.find(
        (r: any) => r.adminId.toString() === adminId.toString()
      );
      return {
        _id: n._id,
        eventKey: n.eventKey,
        type: n.type,
        orderId: n.orderId,
        orderNumber: n.orderNumber,
        planId: (n as any).planId,
        planNumber: (n as any).planNumber,
        daysCount: (n as any).daysCount,
        pickupDate: (n as any).pickupDate,
        targetStatus: n.targetStatus,
        total: n.total,
        currency: resolveCurrencyCode(n.currency, LEGACY_DEFAULT_CURRENCY),
        eventTime: n.eventTime,
        isRead: !!readRecord,
        readAt: readRecord?.readAt || null,
        createdAt: n.createdAt
      };
    });

    res.json({
      success: true,
      notifications,
      unreadCount,
      total,
      page,
      totalPages
    });
  } catch (error: any) {
    logSafeError('Error fetching admin notifications', error);
    res.status(500).json({
      success: false,
      code: 'SERVER_ERROR',
      message: 'Failed to fetch admin notifications'
    });
  }
}

export async function getAdminUnreadCount(req: Request, res: Response): Promise<void> {
  try {
    const adminId = (req as any).admin?.id || (req as any).admin?._id;
    if (!adminId) {
      res.status(401).json({ success: false, code: 'UNAUTHORIZED', message: 'Admin authentication required' });
      return;
    }

    const unreadCount = await Notification.countDocuments({
      recipientType: 'ADMIN',
      recipientHash: 'ADMIN',
      'readBy.adminId': { $ne: adminId }
    });

    res.json({ success: true, unreadCount });
  } catch (error: any) {
    res.status(500).json({ success: false, code: 'SERVER_ERROR', message: error.message });
  }
}

export async function markAdminNotificationRead(req: Request, res: Response): Promise<void> {
  try {
    const adminId = (req as any).admin?.id || (req as any).admin?._id;
    const { id } = req.params;

    if (!adminId) {
      res.status(401).json({ success: false, code: 'UNAUTHORIZED', message: 'Admin authentication required' });
      return;
    }

    if (!mongoose.Types.ObjectId.isValid(id)) {
      res.status(400).json({ success: false, code: 'INVALID_ID', message: 'Invalid notification ID' });
      return;
    }

    await Notification.updateOne(
      {
        _id: id,
        recipientType: 'ADMIN',
        recipientHash: 'ADMIN',
        'readBy.adminId': { $ne: adminId }
      },
      {
        $push: {
          readBy: {
            adminId,
            readAt: new Date()
          }
        }
      }
    );

    res.json({ success: true });
  } catch (error: any) {
    res.status(500).json({ success: false, code: 'SERVER_ERROR', message: error.message });
  }
}

export async function markAllAdminNotificationsRead(req: Request, res: Response): Promise<void> {
  try {
    const adminId = (req as any).admin?.id || (req as any).admin?._id;
    if (!adminId) {
      res.status(401).json({ success: false, code: 'UNAUTHORIZED', message: 'Admin authentication required' });
      return;
    }

    // Only notifications created up to this exact moment are marked read!
    const beforeDate = req.body?.before ? new Date(req.body.before) : new Date();

    await Notification.updateMany(
      {
        recipientType: 'ADMIN',
        recipientHash: 'ADMIN',
        createdAt: { $lte: beforeDate },
        'readBy.adminId': { $ne: adminId }
      },
      {
        $push: {
          readBy: {
            adminId,
            readAt: new Date()
          }
        }
      }
    );

    res.json({ success: true, markedBefore: beforeDate });
  } catch (error: any) {
    res.status(500).json({ success: false, code: 'SERVER_ERROR', message: error.message });
  }
}

// ============================================================================
// CUSTOMER (GUEST) NOTIFICATIONS & PROTECTED ORDER DETAILS
// ============================================================================

export async function getCustomerNotifications(req: Request, res: Response): Promise<void> {
  try {
    const rawToken = req.headers['x-guest-token'] as string;
    if (!rawToken || typeof rawToken !== 'string' || !rawToken.trim()) {
      res.status(401).json({
        success: false,
        code: 'MISSING_GUEST_TOKEN',
        message: 'Guest token header required'
      });
      return;
    }

    const guestHash = hashGuestToken(rawToken);
    const { status = 'all', page: pageQuery = '1', limit: limitQuery = '20' } = req.query;

    const filter: any = {
      recipientType: 'GUEST',
      recipientHash: guestHash,
      type: { $ne: 'ORDER_STATUS_CHANGED' }
    };

    if (status === 'unread') {
      filter.isRead = false;
    }

    const page = Math.max(1, parseInt(String(pageQuery), 10) || 1);
    const limit = Math.max(1, Math.min(100, parseInt(String(limitQuery), 10) || 20));
    const skip = (page - 1) * limit;

    const [total, unreadCount, rawNotifications] = await Promise.all([
      Notification.countDocuments(filter),
      Notification.countDocuments({
        recipientType: 'GUEST',
        recipientHash: guestHash,
        type: { $ne: 'ORDER_STATUS_CHANGED' },
        isRead: false
      }),
      Notification.find(filter)
        .sort({ eventTime: -1, createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean()
    ]);

    const totalPages = Math.max(1, Math.ceil(total / limit));

    const notifications = rawNotifications.map((n) => ({
      _id: n._id,
      eventKey: n.eventKey,
      type: n.type,
      orderId: n.orderId,
      orderNumber: n.orderNumber,
      planId: (n as any).planId,
      planNumber: (n as any).planNumber,
      daysCount: (n as any).daysCount,
      pickupDate: (n as any).pickupDate,
      targetStatus: n.targetStatus,
      total: n.total,
      currency: n.currency,
      eventTime: n.eventTime,
      isRead: !!n.isRead,
      readAt: n.readAt || null,
      createdAt: n.createdAt
    }));

    res.json({
      success: true,
      notifications,
      unreadCount,
      total,
      page,
      totalPages
    });
  } catch (error: any) {
    logSafeError('Error fetching customer notifications', error);
    res.status(500).json({
      success: false,
      code: 'SERVER_ERROR',
      message: 'Failed to fetch customer notifications'
    });
  }
}

export async function getCustomerUnreadCount(req: Request, res: Response): Promise<void> {
  try {
    const rawToken = req.headers['x-guest-token'] as string;
    if (!rawToken || typeof rawToken !== 'string' || !rawToken.trim()) {
      res.json({ success: true, unreadCount: 0 });
      return;
    }

    const guestHash = hashGuestToken(rawToken);
    const unreadCount = await Notification.countDocuments({
      recipientType: 'GUEST',
      recipientHash: guestHash,
      type: { $ne: 'ORDER_STATUS_CHANGED' },
      isRead: false
    });

    res.json({ success: true, unreadCount });
  } catch (error: any) {
    res.status(500).json({ success: false, code: 'SERVER_ERROR', message: error.message });
  }
}

export async function markCustomerNotificationRead(req: Request, res: Response): Promise<void> {
  try {
    const rawToken = req.headers['x-guest-token'] as string;
    if (!rawToken || typeof rawToken !== 'string' || !rawToken.trim()) {
      res.status(401).json({ success: false, code: 'MISSING_GUEST_TOKEN', message: 'Guest token required' });
      return;
    }

    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      res.status(400).json({ success: false, code: 'INVALID_ID', message: 'Invalid notification ID' });
      return;
    }

    const guestHash = hashGuestToken(rawToken);
    const result = await Notification.updateOne(
      {
        _id: id,
        recipientType: 'GUEST',
        recipientHash: guestHash
      },
      {
        $set: {
          isRead: true,
          readAt: new Date()
        }
      }
    );

    if (result.matchedCount === 0) {
      res.status(404).json({
        success: false,
        code: 'NOTIFICATION_NOT_FOUND',
        message: 'Notification not found or access denied'
      });
      return;
    }

    res.json({ success: true });
  } catch (error: any) {
    res.status(500).json({ success: false, code: 'SERVER_ERROR', message: error.message });
  }
}

export async function markAllCustomerNotificationsRead(req: Request, res: Response): Promise<void> {
  try {
    const rawToken = req.headers['x-guest-token'] as string;
    if (!rawToken || typeof rawToken !== 'string' || !rawToken.trim()) {
      res.status(401).json({ success: false, code: 'MISSING_GUEST_TOKEN', message: 'Guest token required' });
      return;
    }

    const guestHash = hashGuestToken(rawToken);
    const beforeDate = req.body?.before ? new Date(req.body.before) : new Date();

    await Notification.updateMany(
      {
        recipientType: 'GUEST',
        recipientHash: guestHash,
        createdAt: { $lte: beforeDate },
        isRead: false
      },
      {
        $set: {
          isRead: true,
          readAt: new Date()
        }
      }
    );

    res.json({ success: true, markedBefore: beforeDate });
  } catch (error: any) {
    res.status(500).json({ success: false, code: 'SERVER_ERROR', message: error.message });
  }
}

// Protected Customer Order Details (Authenticated Customer or Guest Token)
export async function getCustomerOrderDetails(req: AuthRequest, res: Response): Promise<void> {
  try {
    const rawToken = req.headers['x-guest-token'] as string;
    const guestHash = rawToken && typeof rawToken === 'string' && rawToken.trim()
      ? hashGuestToken(rawToken)
      : '';

    if (!req.customer && !guestHash) {
      res.status(401).json({
        success: false,
        code: 'MISSING_GUEST_TOKEN',
        message: 'Authentication or guest token required to view order details'
      });
      return;
    }

    const { id } = req.params;
    const filter = mongoose.Types.ObjectId.isValid(id) ? { _id: id } : { orderNumber: id };

    const order = await Order.findOne(filter);
    if (!order) {
      res.status(404).json({
        success: false,
        code: 'ORDER_NOT_FOUND',
        message: 'Order not found'
      });
      return;
    }

    const hasAccess = order.customerId
      ? req.customer?.id === String(order.customerId)
      : Boolean(guestHash && order.guestTokenHash && order.guestTokenHash === guestHash);

    if (!hasAccess) {
      res.status(403).json({
        success: false,
        code: 'ORDER_ACCESS_DENIED',
        message: 'You are not authorized to view this order'
      });
      return;
    }

    res.json({
      success: true,
      order: toCustomerOrderDTO(order)
    });
  } catch (error: any) {
    res.status(500).json({ success: false, code: 'SERVER_ERROR', message: error.message });
  }
}
