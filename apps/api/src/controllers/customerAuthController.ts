import { Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { Customer } from '../models/Customer.js';
import { Order } from '../models/Order.js';
import { ENV } from '../config/env.js';
import { AuthRequest } from '../types/index.js';
import {
  isValidCustomerPassword,
  isValidEmail,
  isValidPhone,
  normalizeEmail,
  normalizePhone
} from '../utils/normalize.js';
import { toCustomerDTO, toCustomerOrderDTO } from '../utils/customerDto.js';

const INVALID_CREDENTIALS_RESPONSE = {
  success: false,
  code: 'INVALID_CREDENTIALS',
  message: 'Invalid email/phone or password'
};

export async function register(req: Request, res: Response): Promise<void> {
  const rawEmail = typeof req.body?.email === 'string' ? req.body.email : '';
  const rawUsername = typeof req.body?.username === 'string' ? req.body.username : '';
  const rawPhone = typeof req.body?.phone === 'string' ? req.body.phone : '';
  const rawPassword = typeof req.body?.password === 'string' ? req.body.password : '';

  const email = normalizeEmail(rawEmail);
  const username = rawUsername.trim();
  const phone = normalizePhone(rawPhone);

  if (!email || !isValidEmail(email)) {
    res.status(400).json({
      success: false,
      code: 'VALIDATION_ERROR',
      message: 'Valid email address is required'
    });
    return;
  }

  if (!username || username.length < 2 || username.length > 100) {
    res.status(400).json({
      success: false,
      code: 'VALIDATION_ERROR',
      message: 'Username must be between 2 and 100 characters'
    });
    return;
  }

  if (!phone || !isValidPhone(phone)) {
    res.status(400).json({
      success: false,
      code: 'VALIDATION_ERROR',
      message: 'Valid phone number is required (7-15 digits)'
    });
    return;
  }

  if (!isValidCustomerPassword(rawPassword)) {
    res.status(400).json({
      success: false,
      code: 'VALIDATION_ERROR',
      message: 'Password must be between 6 and 128 characters'
    });
    return;
  }

  const existingEmail = await Customer.findOne({ email }).select('_id').lean();
  if (existingEmail) {
    res.status(409).json({
      success: false,
      code: 'EMAIL_EXISTS',
      message: 'An account with this email already exists'
    });
    return;
  }

  const existingPhone = await Customer.findOne({ phone }).select('_id').lean();
  if (existingPhone) {
    res.status(409).json({
      success: false,
      code: 'PHONE_EXISTS',
      message: 'An account with this phone number already exists'
    });
    return;
  }

  const passwordHash = await bcrypt.hash(rawPassword, 10);

  try {
    const customer = await Customer.create({
      email,
      username,
      phone,
      passwordHash,
      isActive: true
    });

    const token = jwt.sign(
      {
        id: customer._id.toString(),
        email: customer.email,
        role: 'customer',
        tokenVersion: customer.tokenVersion ?? 0
      },
      ENV.JWT_SECRET,
      { expiresIn: ENV.JWT_EXPIRES_IN as jwt.SignOptions['expiresIn'] }
    );

    res.status(201).json({
      success: true,
      customer: toCustomerDTO(customer),
      token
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

export async function login(req: Request, res: Response): Promise<void> {
  const rawIdentifier =
    typeof req.body?.identifier === 'string'
      ? req.body.identifier
      : typeof req.body?.emailOrPhone === 'string'
      ? req.body.emailOrPhone
      : typeof req.body?.login === 'string'
      ? req.body.login
      : '';
  const rawPassword = typeof req.body?.password === 'string' ? req.body.password : '';

  const trimmedIdentifier = rawIdentifier.trim();
  if (!trimmedIdentifier || !rawPassword) {
    res.status(400).json({
      success: false,
      code: 'VALIDATION_ERROR',
      message: 'Email or phone number and password are required'
    });
    return;
  }

  let query: { email: string } | { phone: string } | null = null;
  if (trimmedIdentifier.includes('@')) {
    const normalizedEmail = normalizeEmail(trimmedIdentifier);
    if (normalizedEmail) {
      query = { email: normalizedEmail };
    }
  } else {
    const normalizedPhone = normalizePhone(trimmedIdentifier);
    if (normalizedPhone) {
      query = { phone: normalizedPhone };
    }
  }

  if (!query) {
    res.status(401).json(INVALID_CREDENTIALS_RESPONSE);
    return;
  }

  const customer = await Customer.findOne(query).select('+passwordHash');
  if (!customer) {
    res.status(401).json(INVALID_CREDENTIALS_RESPONSE);
    return;
  }

  const isMatch = await bcrypt.compare(rawPassword, customer.passwordHash);
  if (!isMatch) {
    res.status(401).json(INVALID_CREDENTIALS_RESPONSE);
    return;
  }

  if (customer.isActive === false) {
    res.status(403).json({
      success: false,
      code: 'ACCOUNT_DISABLED',
      message: 'Your account has been disabled'
    });
    return;
  }

  const token = jwt.sign(
    {
      id: customer._id.toString(),
      email: customer.email,
      role: 'customer',
      tokenVersion: customer.tokenVersion ?? 0
    },
    ENV.JWT_SECRET,
    { expiresIn: ENV.JWT_EXPIRES_IN as jwt.SignOptions['expiresIn'] }
  );

  res.json({
    success: true,
    customer: toCustomerDTO(customer),
    token
  });
}

export async function logout(_req: Request, res: Response): Promise<void> {
  res.json({
    success: true,
    message: 'Logged out successfully'
  });
}

export async function getMe(req: AuthRequest, res: Response): Promise<void> {
  if (!req.customer) {
    res.status(401).json({
      success: false,
      code: 'UNAUTHORIZED',
      message: 'Authentication required'
    });
    return;
  }

  const customer = await Customer.findById(req.customer.id).lean();
  if (!customer) {
    res.status(401).json({
      success: false,
      code: 'UNAUTHORIZED',
      message: 'Invalid or expired customer session'
    });
    return;
  }

  if (customer.isActive === false) {
    res.status(403).json({
      success: false,
      code: 'ACCOUNT_DISABLED',
      message: 'Your account has been disabled'
    });
    return;
  }

  res.json({
    success: true,
    customer: toCustomerDTO(customer)
  });
}

export async function getMyOrders(req: AuthRequest, res: Response): Promise<void> {
  if (!req.customer) {
    res.status(401).json({
      success: false,
      code: 'UNAUTHORIZED',
      message: 'Authentication required'
    });
    return;
  }

  const page = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1);
  const limit = Math.max(1, Math.min(100, parseInt(String(req.query.limit || '20'), 10) || 20));
  const skip = (page - 1) * limit;

  const filter = { customerId: req.customer.id };
  const [total, rawOrders] = await Promise.all([
    Order.countDocuments(filter),
    Order.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean()
  ]);

  const totalPages = Math.max(1, Math.ceil(total / limit));

  res.json({
    success: true,
    orders: rawOrders.map(toCustomerOrderDTO),
    total,
    page,
    totalPages
  });
}
