import { Request, Response } from 'express';
import mongoose from 'mongoose';
import { Customer } from '../models/Customer.js';
import { Order } from '../models/Order.js';
import { toCustomerDTO } from '../utils/customerDto.js';
import { normalizePhone } from '../utils/normalize.js';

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
    orders,
    ordersTotal,
    page,
    totalPages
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
