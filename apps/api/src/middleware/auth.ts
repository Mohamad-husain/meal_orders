import { Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { ENV } from '../config/env.js';
import { AuthRequest } from '../types/index.js';

interface TokenPayload {
  id: string;
  email: string;
}

export function requireAdmin(req: AuthRequest, res: Response, next: NextFunction): void {
  let token = req.cookies?.[ENV.COOKIE_NAME];

  if (!token && req.headers.authorization) {
    const parts = req.headers.authorization.split(' ');
    if (parts.length === 2 && parts[0] === 'Bearer') {
      token = parts[1];
    }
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
    req.admin = {
      id: decoded.id,
      email: decoded.email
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
