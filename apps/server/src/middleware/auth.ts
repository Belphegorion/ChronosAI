import type { Request, Response, NextFunction } from 'express';
import mongoose from 'mongoose';
import type { EnvConfig, UserRole } from '@chronosai/shared-types';
import { verifyAccessToken, type AccessTokenPayload } from '../utils/crypto.js';
import { TenantContext } from '../tenancy/tenantContext.js';
import { getUserSessionState } from '../services/sessionAuthCacheService.js';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AccessTokenPayload;
    }
  }
}

export function authenticate(config: EnvConfig) {
  return (req: Request, res: Response, next: NextFunction): void => {
    void (async () => {
      let token = req.cookies?.accessToken || req.cookies?.jwt;
      if (!token && req.headers.authorization) {
        const match = req.headers.authorization.match(/^Bearer\s+(.+)$/i);
        if (match) {
          token = match[1];
        }
      }

      if (!token) {
        res.status(401).json({
          type: 'https://chronosai.internal/errors/unauthorized',
          title: 'Unauthorized',
          status: 401,
          detail: 'Authentication token is required',
          instance: req.originalUrl,
        });
        return;
      }

      let payload: AccessTokenPayload;
      try {
        payload = verifyAccessToken(token, config.JWT_ACCESS_SECRET);
      } catch (err: any) {
        const isExpired = err?.name === 'TokenExpiredError';
        res.status(401).json({
          type: 'https://chronosai.internal/errors/unauthorized',
          title: isExpired ? 'Access Token Expired' : 'Unauthorized',
          status: 401,
          detail: isExpired
            ? 'Access token has expired. Please refresh session via /api/auth/refresh'
            : 'Invalid or expired access token',
          instance: req.originalUrl,
        });
        return;
      }

      if (!payload.institutionId || !payload.userId || !payload.role) {
        res.status(401).json({
          type: 'https://chronosai.internal/errors/unauthorized',
          title: 'Unauthorized',
          status: 401,
          detail: 'Malformed access token payload',
          instance: req.originalUrl,
        });
        return;
      }

      if (mongoose.connection.readyState === 1) {
        const sessionState = await getUserSessionState(payload.userId, config.REDIS_URL);
        if (sessionState) {
          if (sessionState.status === 'SUSPENDED' || sessionState.status === 'DISABLED') {
            res.status(401).json({
              type: 'https://chronosai.internal/errors/unauthorized',
              title: 'Unauthorized',
              status: 401,
              detail: 'Account has been suspended or disabled',
              instance: req.originalUrl,
            });
            return;
          }

          if (typeof payload.tokenVersion === 'number') {
            if (payload.tokenVersion !== sessionState.tokenVersion) {
              res.status(401).json({
                type: 'https://chronosai.internal/errors/unauthorized',
                title: 'Unauthorized',
                status: 401,
                detail: 'Session has been invalidated. Please sign in again.',
                instance: req.originalUrl,
              });
              return;
            }
          } else if (sessionState.tokenVersion > 0 || config.NODE_ENV === 'production') {
            res.status(401).json({
              type: 'https://chronosai.internal/errors/unauthorized',
              title: 'Unauthorized',
              status: 401,
              detail: 'Session has been invalidated. Please sign in again.',
              instance: req.originalUrl,
            });
            return;
          }
        } else if (typeof payload.tokenVersion === 'number' || config.NODE_ENV === 'production') {
          res.status(401).json({
            type: 'https://chronosai.internal/errors/unauthorized',
            title: 'Unauthorized',
            status: 401,
            detail: 'User account no longer active',
            instance: req.originalUrl,
          });
          return;
        }
      }

      req.user = payload;
      // Bind tenant context for downstream database operations outside the catch block
      TenantContext.run(payload.institutionId, () => {
        next();
      });
    })().catch(next);
  };
}

export function optionalAuthenticate(config: EnvConfig) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    let token = req.cookies?.accessToken || req.cookies?.jwt;
    if (!token && req.headers.authorization) {
      const match = req.headers.authorization.match(/^Bearer\s+(.+)$/i);
      if (match) {
        token = match[1];
      }
    }
    if (!token) {
      next();
      return;
    }
    try {
      const payload = verifyAccessToken(token, config.JWT_ACCESS_SECRET);
      if (payload.institutionId && payload.userId && payload.role) {
        req.user = payload;
        TenantContext.run(payload.institutionId, () => {
          next();
        });
        return;
      }
    } catch {
      // Ignore invalid/expired token on optional-auth routes like /logout
    }
    next();
  };
}

export function requireRole(...allowedRoles: UserRole[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({
        type: 'https://chronosai.internal/errors/unauthorized',
        title: 'Unauthorized',
        status: 401,
        detail: 'Authentication required',
        instance: req.originalUrl,
      });
      return;
    }

    if (!allowedRoles.includes(req.user.role)) {
      res.status(403).json({
        type: 'https://chronosai.internal/errors/forbidden',
        title: 'Forbidden',
        status: 403,
        detail: `User role '${req.user.role}' lacks permission to perform this action`,
        instance: req.originalUrl,
      });
      return;
    }

    next();
  };
}

export function requireDepartmentScope() {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({
        type: 'https://chronosai.internal/errors/unauthorized',
        title: 'Unauthorized',
        status: 401,
        detail: 'Authentication required',
        instance: req.originalUrl,
      });
      return;
    }

    if (req.user.role === 'HOD') {
      if (!req.user.departmentId) {
        res.status(403).json({
          type: 'https://chronosai.internal/errors/forbidden',
          title: 'Forbidden',
          status: 403,
          detail: 'HOD has no designated department assigned',
          instance: req.originalUrl,
        });
        return;
      }

      const targetDepartmentId =
        req.params.departmentId ||
        req.body?.departmentId ||
        (req.query?.departmentId as string);

      if (targetDepartmentId && targetDepartmentId.toString() !== req.user.departmentId.toString()) {
        res.status(403).json({
          type: 'https://chronosai.internal/errors/forbidden',
          title: 'Forbidden',
          status: 403,
          detail: 'HOD cannot manage resources outside their designated department',
          instance: req.originalUrl,
        });
        return;
      }
    }

    next();
  };
}
