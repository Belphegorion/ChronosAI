import express, { type Request, type Response, type NextFunction } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import compression from 'compression';
import mongoose from 'mongoose';
import type { EnvConfig } from '@chronosai/shared-types';
import { createAuthRouter } from './routes/authRoutes.js';
import { createAcademicRouter } from './routes/academicRoutes.js';
import { createCalendarRouter } from './routes/calendarRoutes.js';
import { createOnboardingRouter } from './routes/onboardingRoutes.js';
import { createImportRouter } from './routes/importRoutes.js';
import { createTimetableRouter } from './routes/timetableRoutes.js';
import { createExportRouter } from './routes/exportRoutes.js';
import { createDemoRouter } from './routes/demoRoutes.js';
import {
  createTeacherSelfServiceRouter,
  createTeachersManagementRouter,
} from './routes/teacherRoutes.js';
import {
  createLeaveRouter,
  createNotificationRouter,
  createSubstitutionRouter,
} from './routes/leaveRoutes.js';
import type { RateLimiterOptions } from './middleware/rateLimiters.js';

import { randomUUID } from 'node:crypto';
import { TenantContext } from './tenancy/tenantContext.js';
import { logger, sanitizeLogString } from './utils/logger.js';
import { getMetricsSnapshot } from './utils/metrics.js';
import { buildOpenApiSpec, renderOpenApiHtml } from './docs/openapi.js';
import { authenticate, requireRole } from './middleware/auth.js';
import { appVersionCheck } from './middleware/appVersionMiddleware.js';
import { createSystemRouter } from './routes/systemRoutes.js';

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
          `${req.method} ${sanitizeLogString(req.originalUrl)} - ${res.statusCode} (${duration}ms)`,
          {
            requestId,
            institutionId: String(tenantId),
          }
        );
      }
    });

    next();
  });

  // Trust proxy strictly opt-in via TRUST_PROXY (default false prevents X-Forwarded-For spoofing)
  app.set('trust proxy', config.TRUST_PROXY ?? false);

  // Security Middleware
  app.use(helmet());
  app.use(compression());
  app.use(
    cors({
      origin: config.CLIENT_URL,
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: [
        'Content-Type',
        'Authorization',
        'X-Requested-With',
        'X-Request-Id',
        'X-Client-Platform',
        'X-App-Version',
        'X-Device-Id',
        'Idempotency-Key',
        'If-None-Match',
      ],
      exposedHeaders: [
        'ETag',
        'X-App-Update-Recommended',
        'X-App-Recommended-Version',
        'X-App-Update-Required',
        'X-App-Min-Version',
        'X-App-Update-Url',
        'X-App-Update-Message',
      ],
    })
  );

  // Parsing Middleware
  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true, limit: '10mb' }));
  app.use(cookieParser());
  app.use(appVersionCheck());

  const startTime = Date.now();

  // Health & Readiness Endpoint
  app.get('/health', async (req: Request, res: Response) => {
    const mongoState = mongoose.connection.readyState;
    const mongoStatus =
      mongoState === 1 ? 'connected' : mongoState === 2 ? 'connecting' : 'disconnected';

    let solverStatus = 'unprobed';
    if (req.query.ready === 'true' || req.query.deep === 'true') {
      try {
        const solverUrl = config.SOLVER_URL || 'http://localhost:8000';
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 2000);
        const resp = await fetch(`${solverUrl}/health`, { signal: controller.signal }).catch(
          () => null
        );
        clearTimeout(timeout);
        solverStatus = resp && resp.ok ? 'connected' : 'unreachable';
      } catch {
        solverStatus = 'unreachable';
      }
    }

    const isReady = mongoState === 1 || config.NODE_ENV === 'test';
    const statusCode = req.query.ready === 'true' && !isReady ? 503 : 200;

    res.status(statusCode).json({
      status: isReady ? 'healthy' : 'degraded',
      uptimeSeconds: Math.floor((Date.now() - startTime) / 1000),
      timestamp: new Date().toISOString(),
      version: '2.0.0',
      environment: config.NODE_ENV,
      services: {
        server: 'healthy',
        database: mongoStatus,
        solver: solverStatus,
      },
    });
  });

  // API Routers
  const authRouter = createAuthRouter(config, rateLimitOptions);
  const onboardingRouter = createOnboardingRouter(config);
  const importRouter = createImportRouter(config, rateLimitOptions);
  const timetableRouter = createTimetableRouter(config);
  const exportRouter = createExportRouter(config);
  const demoRouter = createDemoRouter(config);
  const academicRouter = createAcademicRouter(config);
  const calendarRouter = createCalendarRouter(config);
  const teachersManagementRouter = createTeachersManagementRouter(config);
  const teacherSelfServiceRouter = createTeacherSelfServiceRouter(config);
  const leaveRouter = createLeaveRouter(config);
  const substitutionRouter = createSubstitutionRouter(config);
  const notificationRouter = createNotificationRouter(config);
  const systemRouter = createSystemRouter(config);

  // Canonical Versioned API Routes (v1)
  app.use('/api/v1/auth', authRouter);
  app.use('/api/v1/onboarding', onboardingRouter);
  app.use('/api/v1/import', importRouter);
  app.use('/api/v1/timetables', timetableRouter);
  app.use('/api/v1/exports', exportRouter);
  app.use('/api/v1/demo', demoRouter);
  app.use('/api/v1/calendar', calendarRouter);
  app.use('/api/v1/teachers', teachersManagementRouter);
  app.use('/api/v1/teacher', teacherSelfServiceRouter);
  app.use('/api/v1/leave', leaveRouter);
  app.use('/api/v1/substitutions', substitutionRouter);
  app.use('/api/v1/notifications', notificationRouter);
  app.use('/api/v1/system', systemRouter);
  app.use('/api/v1', academicRouter);

  // Backward-compatible unversioned API aliases
  app.use('/api/auth', authRouter);
  app.use('/api/onboarding', onboardingRouter);
  app.use('/api/import', importRouter);
  app.use('/api/timetables', timetableRouter);
  app.use('/api/exports', exportRouter);
  app.use('/api/demo', demoRouter);
  app.use('/api/calendar', calendarRouter);
  app.use('/api/teachers', teachersManagementRouter);
  app.use('/api/teacher', teacherSelfServiceRouter);
  app.use('/api/leave', leaveRouter);
  app.use('/api/substitutions', substitutionRouter);
  app.use('/api/notifications', notificationRouter);
  app.use('/api/system', systemRouter);
  app.use('/api', academicRouter);

  // Google Play Store Data Safety & Apple 5.1.1(v) Public Account Deletion Disclosure Page
  app.get('/account-deletion', (_req: Request, res: Response) => {
    res.status(200).type('html').send(`<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Asquare (A²) Account &amp; Data Deletion</title></head>
<body style="font-family:system-ui,-apple-system,sans-serif;max-width:680px;margin:40px auto;padding:0 20px;line-height:1.6;color:#18181b;">
<h1>Asquare (A²) Teacher App — Account &amp; Data Deletion</h1>
<p>Teachers using the Asquare (A²) mobile app (<code>com.asquare.teacher</code>) may permanently delete their login credentials and personal session/device tokens at any time:</p>
<ol>
<li><strong>In-App:</strong> Open <em>Alerts &amp; Profile &rarr; Request Account Deletion</em> and confirm with your current password.</li>
<li><strong>Institutional Portal:</strong> Contact your institution administrator to unlink or disable your faculty account.</li>
</ol>
<h2>What Is Immediately Deleted</h2>
<ul>
<li>Personal login email, password hash, active JWT/refresh tokens, device push notification tokens, and ICS calendar subscription links.</li>
</ul>
  <h2>What Is Retained by Your Institution</h2>
  <ul>
  <li>Historical published academic timetables, anonymized faculty timetable slot attribution, and leave/substitution ledger audit entries required by college accreditation records.</li>
  </ul>
  </body></html>`);
  });

  app.get('/privacy', (_req: Request, res: Response) => {
    res.status(200).type('html').send(`<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Asquare (A²) Teacher App — Privacy Policy</title></head>
<body style="font-family:system-ui,-apple-system,sans-serif;max-width:680px;margin:40px auto;padding:0 20px;line-height:1.6;color:#18181b;">
<h1>Asquare (A²) Teacher App — Privacy Policy</h1>
<p>Asquare (A²) Teacher (<code>com.asquare.teacher</code>) processes institutional faculty timetable, academic calendar, leave, substitution, and push notification records solely on behalf of your institution.</p>
<h2>Data Collected &amp; Purpose</h2>
<ul>
<li><strong>Identity &amp; Session:</strong> Institutional email, educator ID, device ID, and encrypted session tokens in device secure storage.</li>
<li><strong>Leave &amp; Attachments:</strong> Leave dates, durations, optional supporting PDFs/images (strictly 5 MB max), and colleague coverage assignments.</li>
<li><strong>Push &amp; Lock-Screen Privacy:</strong> Device push tokens (FCM/Expo) receive redacted generic alerts so sensitive leave codes and remarks are never exposed on the lock screen.</li>
</ul>
<h2>Security &amp; Retention</h2>
<p>Offline caches are encrypted with AES-256-GCM at rest, Android cloud backups are disabled, and personal account credentials/tokens can be deleted immediately via <a href="/account-deletion">Account &amp; Data Deletion</a> or <code>support@asquare.app</code>.</p>
</body></html>`);
  });

  app.get('/terms', (_req: Request, res: Response) => {
    res.status(200).type('html').send(`<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Asquare (A²) Teacher App — Terms of Service</title></head>
<body style="font-family:system-ui,-apple-system,sans-serif;max-width:680px;margin:40px auto;padding:0 20px;line-height:1.6;color:#18181b;">
<h1>Asquare (A²) Teacher App — Terms of Service</h1>
<p>Access to Asquare (A²) Teacher (<code>com.asquare.teacher</code>) is authorized for verified faculty and staff of participating academic institutions.</p>
<ul>
<li>Credentials and biometric device unlocks are personal to the assigned faculty member and must not be shared.</li>
<li>Leave requests, substitution responses, and uploaded supporting documents are subject to your institution's academic and HR policies.</li>
<li>For institutional or faculty support, contact <code>support@asquare.app</code>.</li>
</ul>
</body></html>`);
  });

  // OpenAPI 3.0.3 Documentation & Runtime Observability Metrics
  app.get('/api/docs/openapi.json', (_req: Request, res: Response) => {
    res.status(200).json(buildOpenApiSpec('/api/v1'));
  });
  app.get('/api/v1/docs/openapi.json', (_req: Request, res: Response) => {
    res.status(200).json(buildOpenApiSpec('/api/v1'));
  });
  app.get('/api/docs', (_req: Request, res: Response) => {
    res.status(200).type('html').send(renderOpenApiHtml('/api/docs/openapi.json'));
  });
  app.get('/api/v1/docs', (_req: Request, res: Response) => {
    res.status(200).type('html').send(renderOpenApiHtml('/api/v1/docs/openapi.json'));
  });

  const authMiddleware = authenticate(config);
  const metricsAccess = requireRole('ADMIN');
  app.get('/api/metrics', authMiddleware, metricsAccess, (_req: Request, res: Response) => {
    res.status(200).json(getMetricsSnapshot());
  });
  app.get('/api/v1/metrics', authMiddleware, metricsAccess, (_req: Request, res: Response) => {
    res.status(200).json(getMetricsSnapshot());
  });

  // Root Endpoint
  app.get('/', (_req: Request, res: Response) => {
    res.status(200).json({
      name: 'Asquare (A²) API Gateway',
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
      type: 'https://asquare.internal/errors/not-found',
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
    let type = err.type || 'https://asquare.internal/errors/server-error';
    let detail = err.message || 'Unknown error';

    if (err.name === 'MulterError' || err.code === 'LIMIT_FILE_SIZE') {
      status = 413;
      title = 'Payload Too Large';
      type = 'https://asquare.internal/errors/payload-too-large';
      detail =
        err.code === 'LIMIT_FILE_SIZE'
          ? 'File upload exceeds maximum allowed size of 5MB.'
          : err.message || 'File upload limit exceeded';
    } else if (err.type === 'entity.parse.failed' || (err instanceof SyntaxError && 'body' in err)) {
      status = 400;
      title = 'Invalid JSON Body';
      type = 'https://asquare.internal/errors/bad-request';
      detail = 'Malformed JSON payload in request body';
    } else if (err.name === 'CastError') {
      status = 400;
      title = 'Invalid Resource ID Format';
      type = 'https://asquare.internal/errors/bad-request';
      detail = `Invalid identifier format: '${err.value}'`;
    } else if (err.name === 'ValidationError') {
      status = 422;
      title = 'Validation Failed';
      type = 'https://asquare.internal/errors/validation-failed';
      detail = err.message;
    } else if (err.name === 'VersionError') {
      status = 409;
      title = 'Optimistic Concurrency Conflict';
      type = 'https://asquare.internal/errors/conflict';
      detail = 'The resource was modified by another concurrent operation. Fetch the latest version and retry.';
    } else if (err.code === 11000) {
      status = 409;
      title = 'Duplicate Resource Conflict';
      type = 'https://asquare.internal/errors/conflict';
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
      instance: sanitizeLogString(req.originalUrl),
    });
  });

  return app;
}
