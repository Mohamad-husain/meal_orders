import { Request, Response } from 'express';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { Customer } from '../models/Customer.js';
import { Order } from '../models/Order.js';
import { toCustomerDTO } from '../utils/customerDto.js';
import { resolveCurrencyCode } from '../utils/currency.js';
import {
  isValidCustomerPassword,
  isValidEmail,
  isValidPhone,
  normalizeEmail,
  normalizePhone
} from '../utils/normalize.js';

export async function getAdminUsers(req: Request, res: Response): Promise<void> {
  const { search, status = 'ALL', page: pageQuery = '1', limit: limitQuery = '10' } = req.query;
  const filter: Record<string, any> = {};

  if (typeof status === 'string') {
    const upper = status.toUpperCase();
    if (upper === 'ACTIVE') {
      filter.isActive = true;
    } else if (upper === 'DISABLED') {
      filter.isActive = false;
    }
  }

  if (typeof search === 'string' && search.trim() !== '') {
    const term = search.trim();
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(escaped, 'i');
    const orClauses: Record<string, any>[] = [
      { username: regex },
      { email: regex },
      { phone: regex }
    ];

    const normalizedTerm = normalizePhone(term);
    if (normalizedTerm && normalizedTerm !== term) {
      const escapedPhone = normalizedTerm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      orClauses.push({ phone: new RegExp(escapedPhone, 'i') });
    }

    filter.$or = orClauses;
  }

  const page = Math.max(1, parseInt(String(pageQuery), 10) || 1);
  const limit = Math.max(1, Math.min(100, parseInt(String(limitQuery), 10) || 10));
  const skip = (page - 1) * limit;

  const [total, rawUsers] = await Promise.all([
    Customer.countDocuments(filter),
    Customer.find(filter)
      .select('-passwordHash')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean()
  ]);

  const userIds = rawUsers.map((u) => u._id);
  const orderStats = userIds.length > 0
    ? await Order.aggregate([
        { $match: { customerId: { $in: userIds } } },
        { $group: { _id: '$customerId', count: { $sum: 1 } } }
      ])
    : [];

  const countMap = new Map<string, number>(
    orderStats.map((s) => [String(s._id), Number(s.count) || 0])
  );

  const users = rawUsers.map((u) => ({
    ...toCustomerDTO(u),
    ordersCount: countMap.get(String(u._id)) || 0
  }));

  const totalPages = Math.max(1, Math.ceil(total / limit));

  res.json({
    success: true,
    users,
    total,
    page,
    totalPages
  });
}

export async function getAdminUserById(req: Request, res: Response): Promise<void> {
  const { id } = req.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    res.status(400).json({
      success: false,
      code: 'INVALID_ID',
      message: 'Invalid user ID'
    });
    return;
  }

  const user = await Customer.findById(id).select('-passwordHash').lean();
  if (!user) {
    res.status(404).json({
      success: false,
      code: 'USER_NOT_FOUND',
      message: 'User not found'
    });
    return;
  }

  const page = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1);
  const limit = Math.max(1, Math.min(100, parseInt(String(req.query.limit || '20'), 10) || 20));
  const skip = (page - 1) * limit;

  const orderFilter = { customerId: user._id };
  const [ordersTotal, orders] = await Promise.all([
    Order.countDocuments(orderFilter),
    Order.find(orderFilter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean()
  ]);

  const totalPages = Math.max(1, Math.ceil(ordersTotal / limit));

  res.json({
    success: true,
    user: toCustomerDTO(user),
    orders: orders.map((ord) => ({
      ...ord,
      currency: resolveCurrencyCode(ord.currency)
    })),
    ordersTotal,
    page,
    totalPages
  });
}

export async function updateAdminUser(req: Request, res: Response): Promise<void> {
  const { id } = req.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    res.status(400).json({
      success: false,
      code: 'INVALID_ID',
      message: 'Invalid user ID'
    });
    return;
  }

  const body = req.body || {};
  const hasUsername = body.username !== undefined;
  const hasEmail = body.email !== undefined;
  const hasPhone = body.phone !== undefined;

  if (!hasUsername && !hasEmail && !hasPhone) {
    res.status(400).json({
      success: false,
      code: 'VALIDATION_ERROR',
      message: 'At least one profile field (username, email, or phone) is required'
    });
    return;
  }

  const updates: Record<string, string> = {};

  if (hasUsername) {
    const rawUsername = typeof body.username === 'string' ? body.username : '';
    const username = rawUsername.trim();
    if (!username || username.length < 2 || username.length > 100) {
      res.status(400).json({
        success: false,
        code: 'VALIDATION_ERROR',
        message: 'Username must be between 2 and 100 characters'
      });
      return;
    }
    updates.username = username;
  }

  if (hasEmail) {
    const rawEmail = typeof body.email === 'string' ? body.email : '';
    const email = normalizeEmail(rawEmail);
    if (!email || !isValidEmail(email)) {
      res.status(400).json({
        success: false,
        code: 'VALIDATION_ERROR',
        message: 'Valid email address is required'
      });
      return;
    }

    const existingEmail = await Customer.findOne({ email, _id: { $ne: id } })
      .select('_id')
      .lean();
    if (existingEmail) {
      res.status(409).json({
        success: false,
        code: 'EMAIL_EXISTS',
        message: 'An account with this email already exists'
      });
      return;
    }
    updates.email = email;
  }

  if (hasPhone) {
    const rawPhone = typeof body.phone === 'string' ? body.phone : '';
    const phone = normalizePhone(rawPhone);
    if (!phone || !isValidPhone(phone)) {
      res.status(400).json({
        success: false,
        code: 'VALIDATION_ERROR',
        message: 'Valid phone number is required (7-15 digits)'
      });
      return;
    }

    const existingPhone = await Customer.findOne({ phone, _id: { $ne: id } })
      .select('_id')
      .lean();
    if (existingPhone) {
      res.status(409).json({
        success: false,
        code: 'PHONE_EXISTS',
        message: 'An account with this phone number already exists'
      });
      return;
    }
    updates.phone = phone;
  }

  try {
    const updatedUser = await Customer.findByIdAndUpdate(
      id,
      { $set: updates },
      { new: true, runValidators: true }
    )
      .select('-passwordHash -tokenVersion')
      .lean();

    if (!updatedUser) {
      res.status(404).json({
        success: false,
        code: 'USER_NOT_FOUND',
        message: 'User not found'
      });
      return;
    }

    res.json({
      success: true,
      user: toCustomerDTO(updatedUser)
    });
  } catch (err: any) {
    if (err?.code === 11000) {
      const keyPattern = err.keyPattern || {};
      const errMsg = String(err.message || '');
      if (keyPattern.email || errMsg.includes('email')) {
        res.status(409).json({
          success: false,
          code: 'EMAIL_EXISTS',
          message: 'An account with this email already exists'
        });
        return;
      }
      if (keyPattern.phone || errMsg.includes('phone')) {
        res.status(409).json({
          success: false,
          code: 'PHONE_EXISTS',
          message: 'An account with this phone number already exists'
        });
        return;
      }
      res.status(409).json({
        success: false,
        code: 'DUPLICATE_ACCOUNT',
        message: 'An account with this email or phone number already exists'
      });
      return;
    }
    throw err;
  }
}

export async function updateAdminUserPassword(req: Request, res: Response): Promise<void> {
  const { id } = req.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    res.status(400).json({
      success: false,
      code: 'INVALID_ID',
      message: 'Invalid user ID'
    });
    return;
  }

  const rawPassword = req.body?.password;
  const rawConfirmPassword = req.body?.confirmPassword;

  if (!isValidCustomerPassword(rawPassword)) {
    res.status(400).json({
      success: false,
      code: 'VALIDATION_ERROR',
      message: 'Password must be between 6 and 128 characters'
    });
    return;
  }

  if (typeof rawConfirmPassword !== 'string' || rawPassword !== rawConfirmPassword) {
    res.status(400).json({
      success: false,
      code: 'PASSWORD_MISMATCH',
      message: 'Password and confirm password must match'
    });
    return;
  }

  const passwordHash = await bcrypt.hash(rawPassword, 10);

  const updatedUser = await Customer.findByIdAndUpdate(
    id,
    {
      $set: { passwordHash },
      $inc: { tokenVersion: 1 }
    },
    { new: true }
  )
    .select('-passwordHash -tokenVersion')
    .lean();

  if (!updatedUser) {
    res.status(404).json({
      success: false,
      code: 'USER_NOT_FOUND',
      message: 'User not found'
    });
    return;
  }

  res.json({
    success: true,
    user: toCustomerDTO(updatedUser),
    message: 'Password updated and previous customer sessions invalidated'
  });
}

export async function updateAdminUserStatus(req: Request, res: Response): Promise<void> {
  const { id } = req.params;
  const { isActive } = req.body || {};

  if (!mongoose.Types.ObjectId.isValid(id)) {
    res.status(400).json({
      success: false,
      code: 'INVALID_ID',
      message: 'Invalid user ID'
    });
    return;
  }

  if (typeof isActive !== 'boolean') {
    res.status(400).json({
      success: false,
      code: 'VALIDATION_ERROR',
      message: 'isActive boolean value is required'
    });
    return;
  }

  const user = await Customer.findByIdAndUpdate(
    id,
    { $set: { isActive } },
    { new: true }
  )
    .select('-passwordHash')
    .lean();

  if (!user) {
    res.status(404).json({
      success: false,
      code: 'USER_NOT_FOUND',
      message: 'User not found'
    });
    return;
  }

  res.json({
    success: true,
    user: toCustomerDTO(user)
  });
}
