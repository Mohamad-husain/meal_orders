import { Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { Admin } from '../models/Admin.js';
import { ENV } from '../config/env.js';
import { AuthRequest } from '../types/index.js';

export async function login(req: Request, res: Response): Promise<void> {
  const { email, password } = req.body;

  if (!email || !password) {
    res.status(400).json({
      success: false,
      code: 'VALIDATION_ERROR',
      message: 'Email and password are required'
    });
    return;
  }

  const admin = await Admin.findOne({ email: email.toLowerCase().trim() });
  if (!admin) {
    res.status(401).json({
      success: false,
      code: 'INVALID_CREDENTIALS',
      message: 'Invalid email or password'
    });
    return;
  }

  const isMatch = await bcrypt.compare(password, admin.passwordHash);
  if (!isMatch) {
    res.status(401).json({
      success: false,
      code: 'INVALID_CREDENTIALS',
      message: 'Invalid email or password'
    });
    return;
  }

  const token = jwt.sign(
    { id: admin._id.toString(), email: admin.email, role: 'admin' },
    ENV.JWT_SECRET,
    { expiresIn: '7d' }
  );

  res.cookie(ENV.COOKIE_NAME, token, {
    httpOnly: true,
    secure: ENV.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: 7 * 24 * 60 * 60 * 1000 // 7 days
  });

  res.json({
    success: true,
    admin: {
      id: admin._id,
      email: admin.email
    },
    token
  });
}

export async function logout(_req: Request, res: Response): Promise<void> {
  res.clearCookie(ENV.COOKIE_NAME, {
    httpOnly: true,
    secure: ENV.NODE_ENV === 'production',
    sameSite: 'lax'
  });
  res.json({
    success: true,
    message: 'Logged out successfully'
  });
}

export async function getMe(req: AuthRequest, res: Response): Promise<void> {
  if (!req.admin) {
    res.status(401).json({
      success: false,
      code: 'UNAUTHORIZED',
      message: 'Not authenticated'
    });
    return;
  }

  res.json({
    success: true,
    admin: req.admin
  });
}
