import crypto from 'node:crypto';
import argon2 from 'argon2';
import jwt from 'jsonwebtoken';
import type { Response } from 'express';
import type { UserRole } from '@chronosai/shared-types';

export interface AccessTokenPayload {
  userId: string;
  institutionId: string;
  role: UserRole;
  email?: string;
  departmentId?: string;
  educatorId?: string;
  tokenVersion?: number;
  mustChangePassword?: boolean;
  emailVerified?: boolean;
}

export async function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, {
    type: argon2.argon2id,
    memoryCost: 65536, // 64MB
    timeCost: 3,       // 3 iterations
    parallelism: 4,    // 4 threads
  });
}

export async function verifyPassword(hash: string, plain: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, plain);
  } catch {
    return false;
  }
}

export function generateSecureToken(bytes: number = 32): string {
  return crypto.randomBytes(bytes).toString('hex');
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function signAccessToken(payload: AccessTokenPayload, secret: string): string {
  return jwt.sign(payload, secret, { expiresIn: '15m' });
}

export function verifyAccessToken(token: string, secret: string): AccessTokenPayload {
  return jwt.verify(token, secret) as AccessTokenPayload;
}

export function setAuthCookies(
  res: Response,
  accessToken: string,
  refreshToken: string,
  isProduction: boolean
): void {
  res.cookie('accessToken', accessToken, {
    httpOnly: true,
    secure: isProduction,
    sameSite: 'strict',
    path: '/',
    maxAge: 15 * 60 * 1000, // 15 minutes
  });

  res.cookie('jwt', accessToken, {
    httpOnly: true,
    secure: isProduction,
    sameSite: 'strict',
    path: '/',
    maxAge: 15 * 60 * 1000, // 15 minutes
  });

  res.cookie('refreshToken', refreshToken, {
    httpOnly: true,
    secure: isProduction,
    sameSite: 'strict',
    path: '/',
    maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
  });
}

export function clearAuthCookies(res: Response, isProduction: boolean = false): void {
  const common = {
    httpOnly: true,
    sameSite: 'strict' as const,
    secure: isProduction,
  };
  res.clearCookie('accessToken', { ...common, path: '/' });
  res.clearCookie('jwt', { ...common, path: '/' });
  res.clearCookie('refreshToken', { ...common, path: '/' });
  res.clearCookie('refreshToken', { ...common, path: '/api/auth/refresh' });
  res.clearCookie('refreshToken', { ...common, path: '/api/v1/auth/refresh' });
}
