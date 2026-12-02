import { Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { ENV } from '../config/env.js';
import { Admin } from '../models/Admin.js';
import { Customer } from '../models/Customer.js';
import { AuthRequest } from '../types/index.js';

interface TokenPayload {
  id: string;
  email: string;
  role?: 'admin' | 'customer';
  tokenVersion?: number;
}

function extractBearerToken(req: AuthRequest): string | undefined {
  if (!req.headers.authorization) return undefined;
  const parts = req.headers.authorization.split(' ');
  if (parts.length === 2 && parts[0] === 'Bearer' && parts[1].trim()) {
    return parts[1].trim();
  }
  return undefined;
}

export async function requireAdmin(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  let token = req.cookies?.[ENV.COOKIE_NAME];

  if (!token) {
    token = extractBearerToken(req);
  }

  if (!token) {
    res.status(401).json({
      success: false,
      code: 'UNAUTHORIZED',
      message: 'Authentication required'
    });
    return;
  }

  try {
    const decoded = jwt.verify(token, ENV.JWT_SECRET) as TokenPayload;
    if (!decoded || !decoded.id || (decoded.role && decoded.role !== 'admin')) {
      res.status(403).json({
        success: false,
        code: 'FORBIDDEN',
        message: 'Admin privileges required'
      });
      return;
    }

    const admin = await Admin.findById(decoded.id).select('_id email').lean();
    if (!admin) {
      res.status(401).json({
        success: false,
        code: 'UNAUTHORIZED',
        message: 'Invalid or expired session'
      });
      return;
    }

    req.admin = {
      id: admin._id.toString(),
      email: admin.email
    };
    next();
  } catch {
    res.status(401).json({
      success: false,
      code: 'UNAUTHORIZED',
      message: 'Invalid or expired session'
    });
  }
}

export async function requireCustomer(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  const token = extractBearerToken(req);

  if (!token) {
    res.status(401).json({
      success: false,
      code: 'UNAUTHORIZED',
      message: 'Authentication required'
    });
    return;
  }

  try {
    const decoded = jwt.verify(token, ENV.JWT_SECRET) as TokenPayload;
    if (!decoded || !decoded.id || decoded.role !== 'customer') {
      res.status(401).json({
        success: false,
        code: 'UNAUTHORIZED',
        message: 'Invalid or expired customer session'
      });
      return;
    }

    const customer = await Customer.findById(decoded.id)
      .select('_id email username phone isActive tokenVersion')
      .lean();

    if (!customer) {
      res.status(401).json({
        success: false,
        code: 'UNAUTHORIZED',
        message: 'Invalid or expired customer session'
      });
      return;
    }

    if ((decoded.tokenVersion ?? 0) !== (customer.tokenVersion ?? 0)) {
      res.status(401).json({
        success: false,
        code: 'SESSION_INVALIDATED',
        message: 'Your session is no longer valid. Please sign in again.'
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

    req.customer = {
      id: customer._id.toString(),
      email: customer.email,
      username: customer.username,
      phone: customer.phone
    };
    next();
  } catch {
    res.status(401).json({
      success: false,
      code: 'UNAUTHORIZED',
      message: 'Invalid or expired customer session'
    });
  }
}

export async function optionalCustomer(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  if (!req.headers.authorization) {
    next();
    return;
  }

  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({
      success: false,
      code: 'UNAUTHORIZED',
      message: 'Invalid authorization header'
    });
    return;
  }

  try {
    const decoded = jwt.verify(token, ENV.JWT_SECRET) as TokenPayload;
    if (!decoded || !decoded.id || decoded.role !== 'customer') {
      res.status(401).json({
        success: false,
        code: 'UNAUTHORIZED',
        message: 'Invalid or expired customer session'
      });
      return;
    }

    const customer = await Customer.findById(decoded.id)
      .select('_id email username phone isActive tokenVersion')
      .lean();

    if (!customer) {
      res.status(401).json({
        success: false,
        code: 'UNAUTHORIZED',
        message: 'Invalid or expired customer session'
      });
      return;
    }

    if ((decoded.tokenVersion ?? 0) !== (customer.tokenVersion ?? 0)) {
      res.status(401).json({
        success: false,
        code: 'SESSION_INVALIDATED',
        message: 'Your session is no longer valid. Please sign in again.'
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

    req.customer = {
      id: customer._id.toString(),
      email: customer.email,
      username: customer.username,
      phone: customer.phone
    };
    next();
  } catch {
    res.status(401).json({
      success: false,
      code: 'UNAUTHORIZED',
      message: 'Invalid or expired customer session'
    });
  }
}
