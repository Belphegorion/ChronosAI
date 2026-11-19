import type { Request, Response, NextFunction } from 'express';
import type { EnvConfig, UserRole } from '@chronosai/shared-types';
import { verifyAccessToken, type AccessTokenPayload } from '../utils/crypto.js';
import { TenantContext } from '../tenancy/tenantContext.js';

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
    let token = req.cookies?.accessToken;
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

    try {
      const payload = verifyAccessToken(token, config.JWT_ACCESS_SECRET);
      req.user = payload;
      // Bind tenant context for downstream database operations
      TenantContext.run(payload.institutionId, () => {
        next();
      });
    } catch {
      res.status(401).json({
        type: 'https://chronosai.internal/errors/unauthorized',
        title: 'Unauthorized',
        status: 401,
        detail: 'Invalid or expired access token',
        instance: req.originalUrl,
      });
    }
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
      const targetDepartmentId =
        req.params.departmentId ||
        req.body?.departmentId ||
        (req.query?.departmentId as string);

      if (targetDepartmentId && req.user.departmentId && targetDepartmentId !== req.user.departmentId) {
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
