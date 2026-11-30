import express, { type Request, type Response, type NextFunction } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import type { EnvConfig } from '@chronosai/shared-types';
import { createAuthRouter } from './routes/authRoutes.js';
import { createAcademicRouter } from './routes/academicRoutes.js';
import { createOnboardingRouter } from './routes/onboardingRoutes.js';
import { createImportRouter } from './routes/importRoutes.js';
import { createTimetableRouter } from './routes/timetableRoutes.js';
import { createExportRouter } from './routes/exportRoutes.js';
import { createDemoRouter } from './routes/demoRoutes.js';
import type { RateLimiterOptions } from './middleware/rateLimiters.js';

import { randomUUID } from 'node:crypto';
import { TenantContext } from './tenancy/tenantContext.js';
import { logger } from './utils/logger.js';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      requestId?: string;
    }
  }
}

export function createApp(
  config: EnvConfig,
  mountExtraRoutes?: (app: express.Express) => void,
  rateLimitOptions?: RateLimiterOptions
) {
  const app = express();

  // Request ID & Structured Logging Middleware
  app.use((req: Request, res: Response, next: NextFunction) => {
    const incomingId = req.headers['x-request-id'];
    const requestId =
      typeof incomingId === 'string' && incomingId.trim().length > 0
        ? incomingId.trim()
        : randomUUID();

    req.requestId = requestId;
    res.setHeader('X-Request-Id', requestId);

    const start = Date.now();
    res.on('finish', () => {
      const duration = Date.now() - start;
      const tenantId =
        TenantContext.getTenantId() || req.user?.institutionId || 'ANONYMOUS';
      if (config.NODE_ENV !== 'test') {
        logger.info(
          `${req.method} ${req.originalUrl} - ${res.statusCode} (${duration}ms)`,
          {
            requestId,
            institutionId: String(tenantId),
          }
        );
      }
    });

    next();
  });

  // Security Middleware
  app.use(helmet());
  app.use(
    cors({
      origin: config.CLIENT_URL,
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'X-Request-Id'],
    })
  );

  // Parsing Middleware
  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true, limit: '10mb' }));
  app.use(cookieParser());

  const startTime = Date.now();

  // Health Endpoint
  app.get('/health', (_req: Request, res: Response) => {
    res.status(200).json({
      status: 'healthy',
      uptimeSeconds: Math.floor((Date.now() - startTime) / 1000),
      timestamp: new Date().toISOString(),
      version: '2.0.0',
      environment: config.NODE_ENV,
      services: {
        server: 'healthy',
      },
    });
  });

  // API Routes
  app.use('/api/auth', createAuthRouter(config, rateLimitOptions));
  app.use('/api/onboarding', createOnboardingRouter(config));
  app.use('/api/import', createImportRouter(config, rateLimitOptions));
  app.use('/api/timetables', createTimetableRouter(config));
  app.use('/api/exports', createExportRouter(config));
  app.use('/api/demo', createDemoRouter(config));
  app.use('/api', createAcademicRouter(config));

  // Root Endpoint
  app.get('/', (_req: Request, res: Response) => {
    res.status(200).json({
      name: 'ChronosAI API Gateway',
      version: '2.0.0',
      docs: '/api/docs',
      health: '/health',
    });
  });

  if (mountExtraRoutes) {
    mountExtraRoutes(app);
  }

  // 404 Handler
  app.use((req: Request, res: Response) => {
    res.status(404).json({
      type: 'https://chronosai.internal/errors/not-found',
      title: 'Resource Not Found',
      status: 404,
      detail: `Cannot ${req.method} ${req.originalUrl}`,
      instance: req.originalUrl,
    });
  });

  // RFC 7807 Error Handler
  app.use((err: any, req: Request, res: Response, _next: NextFunction) => {
    let status = typeof err.status === 'number' ? err.status : 500;
    let title = err.title || (status === 500 ? 'Internal Server Error' : 'Request Error');
    let type = err.type || 'https://chronosai.internal/errors/server-error';
    let detail = err.message || 'Unknown error';

    if (err.name === 'MulterError' || err.code === 'LIMIT_FILE_SIZE') {
      status = 413;
      title = 'Payload Too Large';
      type = 'https://chronosai.internal/errors/payload-too-large';
      detail =
        err.code === 'LIMIT_FILE_SIZE'
          ? 'File upload exceeds maximum allowed size of 5MB.'
          : err.message || 'File upload limit exceeded';
    } else if (err.type === 'entity.parse.failed' || (err instanceof SyntaxError && 'body' in err)) {
      status = 400;
      title = 'Invalid JSON Body';
      type = 'https://chronosai.internal/errors/bad-request';
      detail = 'Malformed JSON payload in request body';
    } else if (err.name === 'CastError') {
      status = 400;
      title = 'Invalid Resource ID Format';
      type = 'https://chronosai.internal/errors/bad-request';
      detail = `Invalid identifier format: '${err.value}'`;
    } else if (err.name === 'ValidationError') {
      status = 422;
      title = 'Validation Failed';
      type = 'https://chronosai.internal/errors/validation-failed';
      detail = err.message;
    } else if (err.name === 'VersionError') {
      status = 409;
      title = 'Optimistic Concurrency Conflict';
      type = 'https://chronosai.internal/errors/conflict';
      detail = 'The resource was modified by another concurrent operation. Fetch the latest version and retry.';
    } else if (err.code === 11000) {
      status = 409;
      title = 'Duplicate Resource Conflict';
      type = 'https://chronosai.internal/errors/conflict';
      detail = 'A resource with this unique key already exists.';
    } else if (config.NODE_ENV === 'production' && status === 500) {
      detail = 'An unexpected internal error occurred.';
    }

    if (status >= 500 && config.NODE_ENV !== 'test') {
      logger.error(
        `Internal error processing ${req.method} ${req.originalUrl}: ${err.message}`,
        {
          requestId: req.requestId,
          institutionId: req.user?.institutionId || TenantContext.getTenantId(),
          error: err,
        }
      );
    }

    res.status(status).json({
      type,
      title,
      status,
      detail,
      instance: req.originalUrl,
    });
  });

  return app;
}
