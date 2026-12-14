import type { Request, Response, NextFunction } from 'express';
import mongoose, { Types } from 'mongoose';
import type { EnvConfig } from '@chronosai/shared-types';
import {
  SignupRequestSchema,
  LoginRequestSchema,
  ForgotPasswordRequestSchema,
  ResetPasswordRequestSchema,
  InviteUserRequestSchema,
  ChangePasswordRequestSchema,
  TeacherPasswordSchema,
  RegisterPushTokenRequestSchema,
  AccountDeletionRequestSchema,
  validateTeacherPasswordContext,
  cloneDefaultTimeConfig,
} from '@chronosai/shared-types';
import { Institution, User, RefreshToken, DevicePushToken, Educator } from '../models/index.js';
import { dispatchNotification } from '../services/notificationService.js';
import {
  hashPassword,
  verifyPassword,
  generateSecureToken,
  hashToken,
  signAccessToken,
  setAuthCookies,
  clearAuthCookies,
} from '../utils/crypto.js';
import { recordAuditLog } from '../utils/auditLogger.js';
import { logger } from '../utils/logger.js';
import { recordLoginFailureMetric, recordLoginSuccessMetric } from '../utils/metrics.js';
import { verifyEmail } from '../utils/verifyEmail.js';
import { invalidateUserSessionState } from '../services/sessionAuthCacheService.js';

export function generateSlug(name: string, code: string): string {
  const base = name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 50);

  if (base && base.length >= 2) {
    return base;
  }

  const codeBase = code
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')
    .slice(0, 20);

  return codeBase && codeBase.length >= 2 ? codeBase : `inst-${generateSecureToken(4)}`;
}

export function createAuthController(config: EnvConfig) {
  const isProduction = config.NODE_ENV === 'production';
  const exposeDebugTokens = (): boolean =>
    config.NODE_ENV === 'test' &&
    (config.EXPOSE_DEBUG_TOKENS === true || process.env.EXPOSE_DEBUG_TOKENS === 'true');
  const isMobileClient = (req: Request): boolean =>
    String(req.headers['x-client-platform'] || '').toLowerCase() === 'mobile' ||
    req.body?.platform === 'android' ||
    req.body?.platform === 'ios';

  return {
    async institutionPreview(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const rawCode = typeof req.query.code === 'string' ? req.query.code.trim().toUpperCase() : '';
        if (rawCode.length < 2 || rawCode.length > 16) {
          res.status(400).json({
            type: 'https://chronosai.internal/errors/validation',
            title: 'Invalid Institute Code',
            status: 400,
            detail: 'Provide a valid 2-10 character institution code.',
            instance: req.originalUrl,
          });
          return;
        }

        const institution = await Institution.findOne({ code: rawCode })
          .select('name code slug logoUrl timeConfig')
          .lean();

        if (!institution) {
          res.status(404).json({
            type: 'https://chronosai.internal/errors/not-found',
            title: 'Institution Not Found',
            status: 404,
            detail: `No institution matches code '${rawCode}'.`,
            instance: req.originalUrl,
          });
          return;
        }

        res.status(200).json({
          institution: {
            id: institution._id.toString(),
            name: institution.name,
            code: institution.code,
            slug: institution.slug,
            logoUrl: institution.logoUrl || null,
          },
        });
      } catch (err) {
        next(err);
      }
    },

    async signup(req: Request, res: Response, next: NextFunction): Promise<void> {
      let session: mongoose.ClientSession | null = null;
      let useTransaction = false;
      let createdInstitutionId: Types.ObjectId | null = null;

      try {
        const parseResult = SignupRequestSchema.safeParse(req.body);
        if (!parseResult.success) {
          res.status(400).json({
            type: 'https://chronosai.internal/errors/validation',
            title: 'Validation Error',
            status: 400,
            detail: 'Invalid signup payload',
            errors: parseResult.error.flatten().fieldErrors,
            instance: req.originalUrl,
          });
          return;
        }

        const { name, email, password, institutionName, institutionCode } = parseResult.data;

        // Pre-signup email verification (syntax, burner domain, and DNS MX records)
        const emailCheck = await verifyEmail(email, {
          enableDnsMxCheck: config.ENABLE_DNS_MX_CHECK,
        });
        if (!emailCheck.valid) {
          res.status(400).json({
            message: emailCheck.reason,
            detail: emailCheck.reason,
            title: 'Email Verification Failed',
            status: 400,
            type: 'https://chronosai.internal/errors/email-verification-failed',
            instance: req.originalUrl,
          });
          return;
        }

        const normalizedEmail = emailCheck.normalizedEmail;

        // 1. Check for existing user with this email globally
        const existingUser = await User.findOne({ email: normalizedEmail }).setOptions({ skipTenantScoping: true });
        if (existingUser) {
          res.status(409).json({
            type: 'https://chronosai.internal/errors/conflict',
            title: 'User Already Exists',
            status: 409,
            detail: 'An account with this email address already exists',
            instance: req.originalUrl,
          });
          return;
        }

        // 2. Check for existing institution with this code
        const existingInstitution = await Institution.findOne({ code: institutionCode });
        if (existingInstitution) {
          res.status(409).json({
            type: 'https://chronosai.internal/errors/conflict',
            title: 'Institution Already Exists',
            status: 409,
            detail: 'An institution with this code already exists',
            instance: req.originalUrl,
          });
          return;
        }

        // 3. Generate unique slug with internationalization fallback
        const baseSlug = generateSlug(institutionName, institutionCode);
        let slug = baseSlug;
        let attempt = 0;
        while (await Institution.findOne({ slug })) {
          attempt++;
          slug = `${baseSlug}-${generateSecureToken(3)}`;
          if (attempt > 5) break;
        }

        // 4. Check for transactional session support (MongoDB replica set)
        const isReplicaSet = Boolean(
          (mongoose.connection.getClient() as any)?.topology?.description?.type?.includes('ReplicaSet')
        );

        if (isReplicaSet) {
          try {
            session = await mongoose.startSession();
            session.startTransaction();
            useTransaction = true;
          } catch {
            session = null;
            useTransaction = false;
          }
        }

        const institution = new Institution({
          name: institutionName,
          code: institutionCode,
          slug,
          timeConfig: cloneDefaultTimeConfig(),
          terminology: {
            educator: 'Faculty',
            cohort: 'Section',
            venue: 'Classroom',
          },
          onboarding: {
            status: 'step_1' as const,
            draftData: {},
          },
        });

        await institution.save(session ? { session } : undefined);
        createdInstitutionId = institution._id as Types.ObjectId;

        // 5. Hash password and create root ADMIN User
        const passwordHash = await hashPassword(password);
        const rawVerificationToken = generateSecureToken(32);
        const user = new User({
          institutionId: institution._id,
          email: normalizedEmail,
          passwordHash,
          name,
          role: 'ADMIN' as const,
          emailVerified: false,
          emailVerificationToken: hashToken(rawVerificationToken),
          emailVerificationExpires: new Date(Date.now() + 24 * 60 * 60 * 1000), // 24 hours
        });

        await user.save(session ? { session } : undefined);

        // 6. Issue access and refresh tokens
        const accessToken = signAccessToken(
          {
            userId: user._id.toString(),
            institutionId: institution._id.toString(),
            role: 'ADMIN',
            tokenVersion: user.tokenVersion ?? 0,
            emailVerified: user.emailVerified,
          },
          config.JWT_ACCESS_SECRET
        );

        const rawRefreshToken = generateSecureToken(32);
        const tokenHash = hashToken(rawRefreshToken);
        const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days

        const refreshTokenDoc = new RefreshToken({
          userId: user._id,
          institutionId: institution._id,
          tokenHash,
          expiresAt,
          ipAddress: req.ip,
          userAgent: req.headers['user-agent'],
        });

        await refreshTokenDoc.save(session ? { session } : undefined);

        if (useTransaction && session) {
          await session.commitTransaction();
        }

        // 7. Set httpOnly cookies
        setAuthCookies(res, accessToken, rawRefreshToken, isProduction);

        res.status(201).json({
          user: {
            id: user._id.toString(),
            email: user.email,
            name: user.name,
            role: user.role,
            emailVerified: user.emailVerified,
          },
          institution: {
            id: institution._id.toString(),
            name: institution.name,
            code: institution.code,
            onboarding: {
              status: institution.onboarding.status,
            },
          },
          ...(!isProduction ? { debugVerificationToken: rawVerificationToken } : {}),
        });
      } catch (err) {
        if (useTransaction && session) {
          await session.abortTransaction();
        } else if (createdInstitutionId) {
          // Compensating rollback for standalone MongoDB
          try {
            await Institution.findByIdAndDelete(createdInstitutionId);
          } catch {
            // Ignore rollback errors to surface primary exception
          }
        }
        next(err);
      } finally {
        if (session) {
          await session.endSession();
        }
      }
    },

    async login(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const parseResult = LoginRequestSchema.safeParse(req.body);
        if (!parseResult.success) {
          res.status(400).json({
            type: 'https://chronosai.internal/errors/validation',
            title: 'Validation Error',
            status: 400,
            detail: 'Invalid login payload',
            errors: parseResult.error.flatten().fieldErrors,
            instance: req.originalUrl,
          });
          return;
        }

        const { email, password, institutionCode, deviceId, deviceName, platform, appVersion } =
          parseResult.data;

        // Skip tenant scoping for initial login lookup by global unique email
        const user = await User.findOne({ email }).setOptions({ skipTenantScoping: true });
        if (!user) {
          recordLoginFailureMetric(false);
          if (!isProduction && config.NODE_ENV !== 'test') {
            logger.warn('Login failed: unknown email', { requestId: req.requestId });
          }
          res.status(401).json({
            type: 'https://chronosai.internal/errors/unauthorized',
            title: 'Invalid credentials',
            status: 401,
            detail: 'Invalid email or password',
            instance: req.originalUrl,
          });
          return;
        }

        // Enforce 15-minute lockout without disclosing lock state to unauthenticated callers
        if (user.lockedUntil && user.lockedUntil > new Date()) {
          recordLoginFailureMetric(true);
          if (config.NODE_ENV !== 'test') {
            logger.warn('Login blocked by active account lockout', {
              requestId: req.requestId,
              institutionId: user.institutionId.toString(),
              data: { userId: user._id.toString() },
            });
          }
          await recordAuditLog({
            institutionId: user.institutionId,
            userId: user._id,
            action: 'USER_LOGIN',
            resourceType: 'User',
            resourceId: user._id.toString(),
            diff: { email: user.email, outcome: 'LOCKED_ATTEMPT' },
            req,
          });
          res.status(401).json({
            type: 'https://chronosai.internal/errors/unauthorized',
            title: 'Invalid credentials',
            status: 401,
            detail: 'Invalid email or password',
            instance: req.originalUrl,
          });
          return;
        }

        const isMatch = await verifyPassword(user.passwordHash, password);
        if (!isMatch) {
          user.failedLoginAttempts = (user.failedLoginAttempts || 0) + 1;
          const nowLocked = user.failedLoginAttempts >= 5;
          if (nowLocked) {
            user.lockedUntil = new Date(Date.now() + 15 * 60 * 1000);
          }
          await user.save();
          recordLoginFailureMetric(nowLocked);
          if (config.NODE_ENV !== 'test') {
            logger.warn(nowLocked ? 'Login failed: account locked for 15m' : 'Login failed: invalid password', {
              requestId: req.requestId,
              institutionId: user.institutionId.toString(),
              data: { userId: user._id.toString(), attempts: user.failedLoginAttempts },
            });
          }

          if (nowLocked) {
            await recordAuditLog({
              institutionId: user.institutionId,
              userId: user._id,
              action: 'USER_LOGIN',
              resourceType: 'User',
              resourceId: user._id.toString(),
              diff: {
                email: user.email,
                outcome: 'ACCOUNT_LOCKED',
                attempts: user.failedLoginAttempts,
              },
              req,
            });
          }

          res.status(401).json({
            type: 'https://chronosai.internal/errors/unauthorized',
            title: 'Invalid credentials',
            status: 401,
            detail: 'Invalid email or password',
            instance: req.originalUrl,
          });
          return;
        }

        if (user.status === 'SUSPENDED' || user.status === 'DISABLED') {
          res.status(403).json({
            type: 'https://chronosai.internal/errors/forbidden',
            title: 'Account Inactive',
            status: 403,
            detail: 'Your account has been suspended or disabled by your institution administrator.',
            instance: req.originalUrl,
          });
          return;
        }

        // Reset lockout state & update last login timestamp
        user.failedLoginAttempts = 0;
        user.lockedUntil = undefined;
        if (user.status === 'INVITED') {
          user.status = 'ACTIVE';
        }
        user.lastLoginAt = new Date();
        await user.save();
        recordLoginSuccessMetric();

        const institution = await Institution.findById(user.institutionId);

        if (institutionCode && (!institution || institution.code.toUpperCase() !== institutionCode)) {
          recordLoginFailureMetric(false);
          res.status(401).json({
            type: 'https://chronosai.internal/errors/unauthorized',
            title: 'Invalid credentials',
            status: 401,
            detail: 'Invalid email, password, or institution code',
            instance: req.originalUrl,
          });
          return;
        }

        // Issue tokens
        const accessToken = signAccessToken(
          {
            userId: user._id.toString(),
            institutionId: user.institutionId.toString(),
            role: user.role,
            departmentId: user.departmentId?.toString(),
            educatorId: user.educatorId?.toString(),
            tokenVersion: user.tokenVersion ?? 0,
            mustChangePassword: Boolean(user.mustChangePassword),
            emailVerified: user.emailVerified,
          },
          config.JWT_ACCESS_SECRET
        );

        const rawRefreshToken = generateSecureToken(32);
        const tokenHash = hashToken(rawRefreshToken);
        const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

        await RefreshToken.create({
          userId: user._id,
          institutionId: user.institutionId,
          tokenHash,
          expiresAt,
          ipAddress: req.ip,
          userAgent: req.headers['user-agent'],
          deviceId: deviceId || undefined,
          deviceName: deviceName || undefined,
          platform: platform || (isMobileClient(req) ? 'android' : 'web'),
          appVersion: appVersion || undefined,
          lastUsedAt: new Date(),
        });

        setAuthCookies(res, accessToken, rawRefreshToken, isProduction);

        await recordAuditLog({
          institutionId: user.institutionId,
          userId: user._id,
          action: 'USER_LOGIN',
          resourceType: 'User',
          resourceId: user._id.toString(),
          diff: { email: user.email, role: user.role, platform: platform || 'web' },
          req,
        });

        const mobileMode = isMobileClient(req);
        res.status(200).json({
          user: {
            id: user._id.toString(),
            email: user.email,
            name: user.name,
            role: user.role,
            departmentId: user.departmentId?.toString(),
            educatorId: user.educatorId?.toString(),
            mustChangePassword: Boolean(user.mustChangePassword),
            status: user.status || 'ACTIVE',
            emailVerified: user.emailVerified,
            institutionId: user.institutionId.toString(),
          },
          institution: institution
            ? {
                id: institution._id.toString(),
                name: institution.name,
                code: institution.code,
                slug: institution.slug,
                logoUrl: institution.logoUrl || null,
                isDemo: institution.isDemo,
                expiresAt: institution.expiresAt,
                onboarding: {
                  status: institution.onboarding?.status || 'complete',
                },
                timeConfig: institution.timeConfig,
              }
            : null,
          onboardingStatus: institution?.onboarding?.status || 'complete',
          ...(mobileMode
            ? {
                tokens: {
                  accessToken,
                  refreshToken: rawRefreshToken,
                  expiresInSeconds: 900,
                },
              }
            : {}),
        });
      } catch (err) {
        next(err);
      }
    },

    async refresh(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const mobileMode = isMobileClient(req);
        const rawRefreshToken =
          req.cookies?.refreshToken ||
          (typeof req.body?.refreshToken === 'string' ? req.body.refreshToken : undefined);
        if (!rawRefreshToken) {
          res.status(401).json({
            type: 'https://chronosai.internal/errors/unauthorized',
            title: 'Unauthorized',
            status: 401,
            detail: 'Refresh token cookie is missing',
            instance: req.originalUrl,
          });
          return;
        }

        const presentedHash = hashToken(rawRefreshToken);
        const newRefreshTokenRaw = generateSecureToken(32);
        const newHash = hashToken(newRefreshTokenRaw);

        // Atomic rotation: claim the unrevoked, unexpired token document atomically
        const tokenDoc = await RefreshToken.findOneAndUpdate(
          {
            tokenHash: presentedHash,
            revokedAt: { $exists: false },
            replacedByTokenHash: { $exists: false },
            expiresAt: { $gt: new Date() },
          },
          {
            $set: {
              revokedAt: new Date(),
              replacedByTokenHash: newHash,
            },
          },
          { returnDocument: 'before' }
        ).setOptions({ skipTenantScoping: true });

        // If atomic update failed, investigate why (breached reuse vs expired/missing)
        if (!tokenDoc) {
          const existing = await RefreshToken.findOne({ tokenHash: presentedHash }).setOptions({
            skipTenantScoping: true,
          });

          // Tripwire: Token Reuse Detection
          if (existing && (existing.revokedAt || existing.replacedByTokenHash)) {
            // Neutralize all active refresh tokens and bump tokenVersion immediately
            await RefreshToken.updateMany(
              { userId: existing.userId },
              { revokedAt: new Date() }
            ).setOptions({ skipTenantScoping: true });
            const bumped = await User.findByIdAndUpdate(
              existing.userId,
              { $inc: { tokenVersion: 1 } },
              { returnDocument: 'after' }
            ).setOptions({ skipTenantScoping: true });
            if (bumped) {
              await invalidateUserSessionState(
                bumped._id.toString(),
                { tokenVersion: bumped.tokenVersion ?? 1, status: bumped.status || 'ACTIVE' },
                config.REDIS_URL
              );
            }

            clearAuthCookies(res, isProduction);

            res.status(401).json({
              type: 'https://chronosai.internal/errors/unauthorized',
              title: 'Token reuse detected',
              status: 401,
              detail: 'Security breach detected: Revoked token was reused. All sessions terminated.',
              instance: req.originalUrl,
            });
            return;
          }

          // Invalid or expired token
          clearAuthCookies(res, isProduction);
          res.status(401).json({
            type: 'https://chronosai.internal/errors/unauthorized',
            title: 'Invalid or expired refresh token',
            status: 401,
            detail: 'The refresh token is invalid or has expired',
            instance: req.originalUrl,
          });
          return;
        }

        // Lookup user to ensure active account
        const user = await User.findById(tokenDoc.userId).setOptions({ skipTenantScoping: true });
        if (!user || user.status === 'SUSPENDED' || user.status === 'DISABLED') {
          clearAuthCookies(res, isProduction);
          res.status(401).json({
            type: 'https://chronosai.internal/errors/unauthorized',
            title: 'Unauthorized',
            status: 401,
            detail: !user
              ? 'User associated with token no longer exists'
              : 'Account is suspended or disabled',
            instance: req.originalUrl,
          });
          return;
        }

        // Create new active RefreshToken
        await RefreshToken.create({
          userId: user._id,
          institutionId: user.institutionId,
          tokenHash: newHash,
          expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
          ipAddress: req.ip,
          userAgent: req.headers['user-agent'],
          deviceId: tokenDoc.deviceId || (typeof req.body?.deviceId === 'string' ? req.body.deviceId : undefined),
          deviceName: tokenDoc.deviceName,
          platform: tokenDoc.platform || (mobileMode ? 'android' : 'web'),
          appVersion: typeof req.body?.appVersion === 'string' ? req.body.appVersion : tokenDoc.appVersion,
          lastUsedAt: new Date(),
        });

        // Issue new access token
        const newAccessToken = signAccessToken(
          {
            userId: user._id.toString(),
            institutionId: user.institutionId.toString(),
            role: user.role,
            departmentId: user.departmentId?.toString(),
            educatorId: user.educatorId?.toString(),
            tokenVersion: user.tokenVersion ?? 0,
            mustChangePassword: Boolean(user.mustChangePassword),
            emailVerified: user.emailVerified,
          },
          config.JWT_ACCESS_SECRET
        );

        setAuthCookies(res, newAccessToken, newRefreshTokenRaw, isProduction);

        res.status(200).json({
          message: 'Token refreshed successfully',
          ...(mobileMode
            ? {
                tokens: {
                  accessToken: newAccessToken,
                  refreshToken: newRefreshTokenRaw,
                  expiresInSeconds: 900,
                },
              }
            : {}),
        });
      } catch (err) {
        next(err);
      }
    },

    async logout(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const rawRefreshToken =
          req.cookies?.refreshToken ||
          (typeof req.body?.refreshToken === 'string' ? req.body.refreshToken : undefined);
        const bodyDeviceId = typeof req.body?.deviceId === 'string' ? req.body.deviceId.trim() : undefined;

        let revokedByRefresh = false;
        if (rawRefreshToken) {
          const presentedHash = hashToken(rawRefreshToken);
          const tokenDoc = await RefreshToken.findOneAndUpdate(
            { tokenHash: presentedHash },
            { revokedAt: new Date() }
          ).setOptions({ skipTenantScoping: true });
          const targetDeviceId = bodyDeviceId || tokenDoc?.deviceId;
          if (tokenDoc && targetDeviceId) {
            await DevicePushToken.updateMany(
              { userId: tokenDoc.userId, deviceId: targetDeviceId },
              { $set: { pushEnabled: false, revokedAt: new Date() } }
            ).setOptions({ skipTenantScoping: true });
            revokedByRefresh = true;
          }
        }
        if (!revokedByRefresh && req.user && bodyDeviceId) {
          await DevicePushToken.updateMany(
            { userId: new Types.ObjectId(req.user.userId), deviceId: bodyDeviceId },
            { $set: { pushEnabled: false, revokedAt: new Date() } }
          ).setOptions({ skipTenantScoping: true });
        }

        clearAuthCookies(res, isProduction);

        res.status(200).json({
          message: 'Logged out successfully',
        });
      } catch (err) {
        next(err);
      }
    },

    async forgotPassword(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const parseResult = ForgotPasswordRequestSchema.safeParse(req.body);
        if (!parseResult.success) {
          res.status(400).json({
            type: 'https://chronosai.internal/errors/validation',
            title: 'Validation Error',
            status: 400,
            detail: 'Invalid forgot password payload',
            errors: parseResult.error.flatten().fieldErrors,
            instance: req.originalUrl,
          });
          return;
        }

        const { email } = parseResult.data;
        const user = await User.findOne({ email }).setOptions({ skipTenantScoping: true });

        let debugToken: string | undefined;

        if (user) {
          const rawToken = generateSecureToken(32);
          user.passwordResetToken = hashToken(rawToken);
          user.passwordResetExpires = new Date(Date.now() + 30 * 60 * 1000); // 30 minutes
          await user.save();

          if (exposeDebugTokens()) {
            debugToken = rawToken;
          }
        }

        // Generic response prevents username/email enumeration
        res.status(200).json({
          message: 'If that email exists, a password reset link has been dispatched.',
          ...(debugToken ? { debugResetToken: debugToken } : {}),
        });
      } catch (err) {
        next(err);
      }
    },

    async resetPassword(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const rawToken = typeof req.body?.token === 'string' ? req.body.token : '';
        const rawNewPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
        if (!rawToken || !rawNewPassword) {
          res.status(400).json({
            type: 'https://chronosai.internal/errors/validation',
            title: 'Validation Error',
            status: 400,
            detail: 'Invalid reset password payload',
            instance: req.originalUrl,
          });
          return;
        }

        const hashed = hashToken(rawToken);
        const candidateUser = await User.findOne({
          passwordResetToken: hashed,
          passwordResetExpires: { $gt: new Date() },
        }).setOptions({ skipTenantScoping: true });

        if (!candidateUser) {
          // Validate standard schema so malformed complexity errors still fail predictably on bogus tokens
          const fallbackCheck = ResetPasswordRequestSchema.safeParse(req.body);
          if (!fallbackCheck.success) {
            res.status(400).json({
              type: 'https://chronosai.internal/errors/validation',
              title: 'Validation Error',
              status: 400,
              detail: 'Invalid reset password payload',
              errors: fallbackCheck.error.flatten().fieldErrors,
              instance: req.originalUrl,
            });
            return;
          }
          res.status(400).json({
            type: 'https://chronosai.internal/errors/bad-request',
            title: 'Invalid or Expired Token',
            status: 400,
            detail: 'The password reset token is invalid or has expired',
            instance: req.originalUrl,
          });
          return;
        }

        if (candidateUser.role === 'TEACHER') {
          const pwCheck = TeacherPasswordSchema.safeParse(rawNewPassword);
          if (!pwCheck.success) {
            res.status(400).json({
              type: 'https://chronosai.internal/errors/validation',
              title: 'Validation Error',
              status: 400,
              detail: pwCheck.error.issues[0]?.message || 'Invalid teacher passphrase',
              errors: { newPassword: [pwCheck.error.issues[0]?.message || 'Invalid password'] },
              instance: req.originalUrl,
            });
            return;
          }
          const inst = await Institution.findById(candidateUser.institutionId).lean();
          const ctxRes = validateTeacherPasswordContext(rawNewPassword, {
            name: candidateUser.name,
            email: candidateUser.email,
            institutionCode: inst?.code,
          });
          if (!ctxRes.valid) {
            res.status(400).json({
              type: 'https://chronosai.internal/errors/validation',
              title: 'Validation Error',
              status: 400,
              detail: ctxRes.reasons[0],
              errors: { newPassword: ctxRes.reasons },
              instance: req.originalUrl,
            });
            return;
          }
        } else {
          const parseResult = ResetPasswordRequestSchema.safeParse(req.body);
          if (!parseResult.success) {
            res.status(400).json({
              type: 'https://chronosai.internal/errors/validation',
              title: 'Validation Error',
              status: 400,
              detail: 'Invalid reset password payload',
              errors: parseResult.error.flatten().fieldErrors,
              instance: req.originalUrl,
            });
            return;
          }
        }

        const newHash = await hashPassword(rawNewPassword);

        // Atomic update and token consumption
        const user = await User.findOneAndUpdate(
          {
            _id: candidateUser._id,
            passwordResetToken: hashed,
            passwordResetExpires: { $gt: new Date() },
          },
          {
            $unset: { passwordResetToken: 1, passwordResetExpires: 1, lockedUntil: 1 },
            $set: {
              passwordHash: newHash,
              mustChangePassword: false,
              failedLoginAttempts: 0,
              passwordChangedAt: new Date(),
              ...(candidateUser.status === 'INVITED' ? { status: 'ACTIVE' } : {}),
            },
            $inc: { tokenVersion: 1 },
          },
          { returnDocument: 'after' }
        ).setOptions({ skipTenantScoping: true });

        if (!user) {
          res.status(400).json({
            type: 'https://chronosai.internal/errors/bad-request',
            title: 'Invalid or Expired Token',
            status: 400,
            detail: 'The password reset token is invalid or has expired',
            instance: req.originalUrl,
          });
          return;
        }

        // Invalidate all active sessions across all devices for this user
        await RefreshToken.updateMany(
          { userId: user._id },
          { revokedAt: new Date() }
        ).setOptions({ skipTenantScoping: true });
        await invalidateUserSessionState(
          user._id.toString(),
          { tokenVersion: user.tokenVersion ?? 1, status: user.status || 'ACTIVE' },
          config.REDIS_URL
        );

        clearAuthCookies(res, isProduction);

        res.status(200).json({
          message: 'Password reset successful. Please log in with your new credentials.',
        });
      } catch (err) {
        next(err);
      }
    },

    async changePassword(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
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

        const parsed = ChangePasswordRequestSchema.safeParse(req.body);
        if (!parsed.success) {
          res.status(422).json({
            type: 'https://chronosai.internal/errors/validation',
            title: 'Password Policy Error',
            status: 422,
            detail: parsed.error.issues[0]?.message || 'Invalid password change payload',
            errors: parsed.error.flatten().fieldErrors,
            instance: req.originalUrl,
          });
          return;
        }

        const user = await User.findById(req.user.userId);
        if (!user) {
          res.status(404).json({
            type: 'https://chronosai.internal/errors/not-found',
            title: 'User Not Found',
            status: 404,
            detail: 'User account not found in tenant scope',
            instance: req.originalUrl,
          });
          return;
        }

        const { currentPassword, newPassword } = parsed.data;
        const currentValid = await verifyPassword(user.passwordHash, currentPassword);
        if (!currentValid) {
          res.status(401).json({
            type: 'https://chronosai.internal/errors/unauthorized',
            title: 'Invalid Current Password',
            status: 401,
            detail: 'Current password is incorrect.',
            instance: req.originalUrl,
          });
          return;
        }

        if (currentPassword === newPassword) {
          res.status(422).json({
            type: 'https://chronosai.internal/errors/validation',
            title: 'Password Reuse Not Allowed',
            status: 422,
            detail: 'Choose a new passphrase different from your temporary or current password.',
            instance: req.originalUrl,
          });
          return;
        }

        const inst = await Institution.findById(user.institutionId).lean();
        const ctxRes = validateTeacherPasswordContext(newPassword, {
          name: user.name,
          email: user.email,
          institutionCode: inst?.code,
        });
        if (!ctxRes.valid) {
          res.status(422).json({
            type: 'https://chronosai.internal/errors/validation',
            title: 'Password Policy Error',
            status: 422,
            detail: ctxRes.reasons[0],
            errors: { newPassword: ctxRes.reasons },
            instance: req.originalUrl,
          });
          return;
        }

        user.passwordHash = await hashPassword(newPassword);
        user.mustChangePassword = false;
        user.passwordChangedAt = new Date();
        user.failedLoginAttempts = 0;
        user.lockedUntil = undefined;
        user.tokenVersion = (user.tokenVersion ?? 0) + 1;
        await user.save();

        // Revoke previous refresh tokens and invalidate stale access JWTs
        await RefreshToken.updateMany(
          { userId: user._id },
          { revokedAt: new Date() }
        ).setOptions({ skipTenantScoping: true });
        await invalidateUserSessionState(
          user._id.toString(),
          { tokenVersion: user.tokenVersion, status: user.status || 'ACTIVE' },
          config.REDIS_URL
        );

        const accessToken = signAccessToken(
          {
            userId: user._id.toString(),
            institutionId: user.institutionId.toString(),
            role: user.role,
            departmentId: user.departmentId?.toString(),
            educatorId: user.educatorId?.toString(),
            tokenVersion: user.tokenVersion,
            mustChangePassword: false,
            emailVerified: user.emailVerified,
          },
          config.JWT_ACCESS_SECRET
        );
        const rawRefreshToken = generateSecureToken(32);
        await RefreshToken.create({
          userId: user._id,
          institutionId: user.institutionId,
          tokenHash: hashToken(rawRefreshToken),
          expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
          ipAddress: req.ip,
          userAgent: req.headers['user-agent'],
        });
        setAuthCookies(res, accessToken, rawRefreshToken, isProduction);

        await recordAuditLog({
          institutionId: user.institutionId,
          userId: user._id,
          action: 'TEACHER_PASSWORD_RESET',
          resourceType: 'User',
          resourceId: user._id.toString(),
          diff: { selfServiceChange: true },
          req,
        });

        res.status(200).json({
          message: 'Password updated successfully.',
          mustChangePassword: false,
          ...(isMobileClient(req)
            ? {
                tokens: {
                  accessToken,
                  refreshToken: rawRefreshToken,
                  expiresInSeconds: 900,
                },
              }
            : {}),
        });
      } catch (err) {
        next(err);
      }
    },

    async verifyEmail(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const { token } = req.body;
        if (!token || typeof token !== 'string') {
          res.status(400).json({
            type: 'https://chronosai.internal/errors/validation',
            title: 'Validation Error',
            status: 400,
            detail: 'Verification token is required',
            instance: req.originalUrl,
          });
          return;
        }

        const hashed = hashToken(token);
        const user = await User.findOneAndUpdate(
          {
            emailVerificationToken: hashed,
            emailVerificationExpires: { $gt: new Date() },
          },
          {
            $unset: { emailVerificationToken: 1, emailVerificationExpires: 1 },
            $set: { emailVerified: true },
          },
          { returnDocument: 'after' }
        ).setOptions({ skipTenantScoping: true });

        if (!user) {
          res.status(400).json({
            type: 'https://chronosai.internal/errors/bad-request',
            title: 'Invalid or Expired Token',
            status: 400,
            detail: 'The email verification token is invalid or has expired',
            instance: req.originalUrl,
          });
          return;
        }

        res.status(200).json({
          message: 'Email verified successfully',
        });
      } catch (err) {
        next(err);
      }
    },

    async invite(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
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

        const parseResult = InviteUserRequestSchema.safeParse(req.body);
        if (!parseResult.success) {
          res.status(400).json({
            type: 'https://chronosai.internal/errors/validation',
            title: 'Validation Error',
            status: 400,
            detail: 'Invalid user invite payload',
            errors: parseResult.error.flatten().fieldErrors,
            instance: req.originalUrl,
          });
          return;
        }

        const { email, name, role, departmentId } = parseResult.data;

        // Pre-invite email verification (syntax, burner domain, and DNS MX records)
        const emailCheck = await verifyEmail(email, {
          enableDnsMxCheck: config.ENABLE_DNS_MX_CHECK,
        });
        if (!emailCheck.valid) {
          res.status(400).json({
            message: emailCheck.reason,
            detail: emailCheck.reason,
            title: 'Email Verification Failed',
            status: 400,
            type: 'https://chronosai.internal/errors/email-verification-failed',
            instance: req.originalUrl,
          });
          return;
        }

        const normalizedEmail = emailCheck.normalizedEmail;

        // Check if user already exists
        const existingUser = await User.findOne({ email: normalizedEmail }).setOptions({ skipTenantScoping: true });
        if (existingUser) {
          res.status(409).json({
            type: 'https://chronosai.internal/errors/conflict',
            title: 'User Already Exists',
            status: 409,
            detail: 'An account with this email address already exists',
            instance: req.originalUrl,
          });
          return;
        }

        const rawInviteToken = generateSecureToken(32);
        const inviteTokenHash = hashToken(rawInviteToken);
        const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7-day invite validity

        // Generate unguessable temporary password hash
        const tempPassword = generateSecureToken(16) + 'Aa1!';
        const tempPasswordHash = await hashPassword(tempPassword);

        const newUser = await User.create({
          institutionId: new Types.ObjectId(req.user.institutionId),
          email: normalizedEmail,
          name,
          role,
          departmentId: departmentId ? new Types.ObjectId(departmentId) : undefined,
          passwordHash: tempPasswordHash,
          emailVerified: false,
          passwordResetToken: inviteTokenHash,
          passwordResetExpires: expiresAt,
        });

        await recordAuditLog({
          institutionId: req.user.institutionId,
          userId: req.user.userId,
          action: 'USER_INVITED',
          resourceType: 'User',
          resourceId: newUser._id.toString(),
          diff: { email: normalizedEmail, role, departmentId },
          req,
        });

        res.status(201).json({
          user: {
            id: newUser._id.toString(),
            email: newUser.email,
            name: newUser.name,
            role: newUser.role,
            departmentId: newUser.departmentId?.toString(),
            emailVerified: newUser.emailVerified,
          },
          message: 'Invitation dispatched successfully',
          ...(exposeDebugTokens() ? { debugInviteToken: rawInviteToken } : {}),
        });
      } catch (err) {
        next(err);
      }
    },

    async me(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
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

        const user = await User.findById(req.user.userId);
        if (!user) {
          clearAuthCookies(res, isProduction);
          res.status(404).json({
            type: 'https://chronosai.internal/errors/not-found',
            title: 'User Not Found',
            status: 404,
            detail: 'User could not be found in active tenant scope',
            instance: req.originalUrl,
          });
          return;
        }

        const institution = await Institution.findById(req.user.institutionId);

        res.status(200).json({
          user: {
            id: user._id.toString(),
            email: user.email,
            name: user.name,
            role: user.role,
            departmentId: user.departmentId?.toString(),
            educatorId: user.educatorId?.toString(),
            mustChangePassword: Boolean(user.mustChangePassword),
            status: user.status || 'ACTIVE',
            emailVerified: user.emailVerified,
            institutionId: user.institutionId.toString(),
          },
          institution: institution
            ? {
                id: institution._id.toString(),
                name: institution.name,
                code: institution.code,
                slug: institution.slug,
                logoUrl: institution.logoUrl || null,
                isDemo: institution.isDemo,
                expiresAt: institution.expiresAt,
                timeConfig: institution.timeConfig,
                workingWeekConfig: institution.workingWeekConfig,
                leaveSettings: institution.leaveSettings,
                onboarding: {
                  status: institution.onboarding.status,
                },
              }
            : null,
        });
      } catch (err) {
        next(err);
      }
    },

    async getUsers(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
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

        const users = await User.find({ institutionId: new Types.ObjectId(req.user.institutionId) })
          .select('name email role departmentId educatorId status mustChangePassword emailVerified lastLoginAt createdAt')
          .populate('departmentId', 'name code')
          .sort({ createdAt: -1 })
          .lean();

        res.status(200).json(
          users.map((u) => ({
            id: u._id.toString(),
            name: u.name,
            email: u.email,
            role: u.role,
            departmentId: u.departmentId ? ((u.departmentId as any)._id?.toString() || (u.departmentId as any).toString()) : undefined,
            departmentName: (u.departmentId as any)?.name,
            educatorId: u.educatorId?.toString(),
            status: u.status || 'ACTIVE',
            mustChangePassword: Boolean(u.mustChangePassword),
            emailVerified: u.emailVerified,
            lastLoginAt: u.lastLoginAt,
            createdAt: u.createdAt,
          }))
        );
      } catch (err) {
        next(err);
      }
    },

    async listSessions(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const userId = new Types.ObjectId(req.user!.userId);
        const now = new Date();
        const activeTokens = await RefreshToken.find({
          userId,
          revokedAt: { $exists: false },
          expiresAt: { $gt: now },
        })
          .sort({ lastUsedAt: -1, createdAt: -1 })
          .lean();

        const currentDeviceId = req.headers['x-device-id']?.toString();
        const seenDevices = new Map<string, any>();
        for (const t of activeTokens) {
          const key = t.deviceId || `web-${t._id.toString().slice(-6)}`;
          if (!seenDevices.has(key)) {
            seenDevices.set(key, {
              sessionId: t._id.toString(),
              deviceId: t.deviceId || key,
              deviceName: t.deviceName || (t.platform === 'web' ? 'Web Browser' : 'Mobile Device'),
              platform: t.platform || 'web',
              appVersion: t.appVersion,
              lastUsedAt: t.lastUsedAt || t.createdAt,
              createdAt: t.createdAt,
              isCurrent: Boolean(currentDeviceId && t.deviceId === currentDeviceId),
            });
          }
        }

        res.status(200).json({ sessions: Array.from(seenDevices.values()) });
      } catch (err) {
        next(err);
      }
    },

    async revokeSession(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const deviceId = String(req.params.deviceId || '').trim();
        if (!deviceId) {
          res.status(400).json({
            type: 'https://chronosai.internal/errors/validation',
            title: 'Missing Device ID',
            status: 400,
            detail: 'deviceId parameter is required',
            instance: req.originalUrl,
          });
          return;
        }

        const userId = new Types.ObjectId(req.user!.userId);
        const filter: Record<string, any> = Types.ObjectId.isValid(deviceId)
          ? { userId, $or: [{ deviceId }, { _id: new Types.ObjectId(deviceId) }] }
          : { userId, deviceId };

        const result = await RefreshToken.updateMany(filter, { $set: { revokedAt: new Date() } });
        await DevicePushToken.updateMany(
          { userId, deviceId },
          { $set: { pushEnabled: false, revokedAt: new Date() } }
        );

        await recordAuditLog({
          institutionId: req.user!.institutionId,
          userId: req.user!.userId,
          action: 'DEVICE_REVOKED',
          resourceType: 'RefreshToken',
          resourceId: deviceId,
          diff: { revokedCount: result.modifiedCount },
          req,
        });

        res.status(200).json({ revokedCount: result.modifiedCount });
      } catch (err) {
        next(err);
      }
    },

    async registerPushToken(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const parsed = RegisterPushTokenRequestSchema.safeParse(req.body);
        if (!parsed.success) {
          res.status(422).json({
            type: 'https://chronosai.internal/errors/validation',
            title: 'Invalid Push Token Payload',
            status: 422,
            detail: parsed.error.issues[0]?.message || 'Validation failed',
            errors: parsed.error.flatten().fieldErrors,
            instance: req.originalUrl,
          });
          return;
        }

        const { deviceId, deviceName, platform, provider, pushToken, appVersion } = parsed.data;
        const doc = await DevicePushToken.findOneAndUpdate(
          {
            institutionId: new Types.ObjectId(req.user!.institutionId),
            userId: new Types.ObjectId(req.user!.userId),
            deviceId,
          },
          {
            $set: {
              educatorId: req.user!.educatorId ? new Types.ObjectId(req.user!.educatorId) : undefined,
              deviceName,
              platform,
              provider,
              pushToken,
              pushEnabled: true,
              appVersion,
              lastSeenAt: new Date(),
            },
            $unset: { revokedAt: 1 },
          },
          { upsert: true, returnDocument: 'after' }
        );

        res.status(200).json({
          device: {
            id: doc._id.toString(),
            deviceId: doc.deviceId,
            platform: doc.platform,
            pushEnabled: doc.pushEnabled,
          },
        });
      } catch (err) {
        next(err);
      }
    },

    async requestAccountDeletion(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const parsed = AccountDeletionRequestSchema.safeParse(req.body);
        if (!parsed.success) {
          res.status(422).json({
            type: 'https://chronosai.internal/errors/validation',
            title: 'Validation Error',
            status: 422,
            detail: parsed.error.issues[0]?.message || 'Current password is required',
            errors: parsed.error.flatten().fieldErrors,
            instance: req.originalUrl,
          });
          return;
        }

        const user = await User.findById(req.user!.userId);
        if (!user) {
          res.status(404).json({
            type: 'https://chronosai.internal/errors/not-found',
            title: 'User Not Found',
            status: 404,
            detail: 'Account not found',
            instance: req.originalUrl,
          });
          return;
        }

        const passwordOk = await verifyPassword(user.passwordHash, parsed.data.password);
        if (!passwordOk) {
          res.status(401).json({
            type: 'https://chronosai.internal/errors/unauthorized',
            title: 'Invalid Password',
            status: 401,
            detail: 'Current password is incorrect.',
            instance: req.originalUrl,
          });
          return;
        }

        const deletedSuffix = `${user._id.toString()}-${Date.now()}`;
        user.status = 'DISABLED';
        user.email = `deleted+${deletedSuffix}@redacted.chronosai.local`;
        user.name = 'Deleted User';
        user.passwordHash = await hashPassword(generateSecureToken(24) + 'Aa1!');
        user.emailVerified = false;
        user.mustChangePassword = false;
        user.tokenVersion = (user.tokenVersion ?? 0) + 1;
        const linkedEducatorId = user.educatorId;
        user.educatorId = undefined;
        await user.save();
        await invalidateUserSessionState(
          user._id.toString(),
          { tokenVersion: user.tokenVersion, status: 'DISABLED' },
          config.REDIS_URL
        );

        // Keep historical Educator timetables & attendance records intact; only unlink login & disable ICS feed
        if (linkedEducatorId) {
          await Educator.updateOne(
            { _id: linkedEducatorId, institutionId: user.institutionId },
            {
              $unset: { userId: 1, icsFeedTokenHash: 1 },
              $set: { icsFeedEnabled: false },
            }
          );
        }

        await RefreshToken.updateMany({ userId: user._id }, { $set: { revokedAt: new Date() } });
        await DevicePushToken.updateMany(
          { userId: user._id },
          { $set: { pushEnabled: false, revokedAt: new Date() } }
        );

        await recordAuditLog({
          institutionId: user.institutionId,
          userId: user._id,
          action: 'ACCOUNT_DELETION_REQUESTED',
          resourceType: 'User',
          resourceId: user._id.toString(),
          diff: {
            unlinkedEducatorId: linkedEducatorId?.toString(),
            reason: parsed.data.reason,
          },
          req,
        });

        const admins = await User.find({
          institutionId: user.institutionId,
          role: 'ADMIN',
          status: 'ACTIVE',
          _id: { $ne: user._id },
        })
          .select('_id')
          .lean();

        await Promise.all(
          admins.map((admin) =>
            dispatchNotification(
              {
                institutionId: user.institutionId.toString(),
                recipientUserId: admin._id.toString(),
                type: 'ACCOUNT_DELETION_REQUESTED',
                title: 'Teacher Account Deactivated & Unlinked',
                body: `A faculty member deleted their mobile login credentials. Historical timetable schedules remain preserved.`,
                deepLink: '/app/settings',
              },
              config
            )
          )
        );

        clearAuthCookies(res, isProduction);
        res.status(200).json({
          message:
            'Your login account, sessions, and push tokens have been permanently removed. Institutional timetable history remains anonymized per college record policy.',
        });
      } catch (err) {
        next(err);
      }
    },
  };
}
