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
  validateTeacherPasswordContext,
  cloneDefaultTimeConfig,
} from '@chronosai/shared-types';
import { Institution, User, RefreshToken } from '../models/index.js';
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

  return {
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
        const emailCheck = await verifyEmail(email);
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

        const { email, password } = parseResult.data;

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

        // Issue tokens
        const accessToken = signAccessToken(
          {
            userId: user._id.toString(),
            institutionId: user.institutionId.toString(),
            role: user.role,
            departmentId: user.departmentId?.toString(),
            educatorId: user.educatorId?.toString(),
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
        });

        setAuthCookies(res, accessToken, rawRefreshToken, isProduction);

        await recordAuditLog({
          institutionId: user.institutionId,
          userId: user._id,
          action: 'USER_LOGIN',
          resourceType: 'User',
          resourceId: user._id.toString(),
          diff: { email: user.email, role: user.role },
          req,
        });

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
                isDemo: institution.isDemo,
                expiresAt: institution.expiresAt,
                onboarding: {
                  status: institution.onboarding?.status || 'complete',
                },
                timeConfig: institution.timeConfig,
              }
            : null,
          onboardingStatus: institution?.onboarding?.status || 'complete',
        });
      } catch (err) {
        next(err);
      }
    },

    async refresh(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const rawRefreshToken = req.cookies?.refreshToken;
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
            // Neutralize all active refresh tokens for this user immediately across all sessions
            await RefreshToken.updateMany(
              { userId: existing.userId },
              { revokedAt: new Date() }
            ).setOptions({ skipTenantScoping: true });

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
        });

        // Issue new access token
        const newAccessToken = signAccessToken(
          {
            userId: user._id.toString(),
            institutionId: user.institutionId.toString(),
            role: user.role,
            departmentId: user.departmentId?.toString(),
            educatorId: user.educatorId?.toString(),
            mustChangePassword: Boolean(user.mustChangePassword),
            emailVerified: user.emailVerified,
          },
          config.JWT_ACCESS_SECRET
        );

        setAuthCookies(res, newAccessToken, newRefreshTokenRaw, isProduction);

        res.status(200).json({
          message: 'Token refreshed successfully',
        });
      } catch (err) {
        next(err);
      }
    },

    async logout(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const rawRefreshToken = req.cookies?.refreshToken;
        if (rawRefreshToken) {
          const presentedHash = hashToken(rawRefreshToken);
          await RefreshToken.updateOne(
            { tokenHash: presentedHash },
            { revokedAt: new Date() }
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

          if (!isProduction) {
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
        await user.save();

        // Revoke previous refresh tokens and issue fresh rotated session cookies
        await RefreshToken.updateMany(
          { userId: user._id },
          { revokedAt: new Date() }
        ).setOptions({ skipTenantScoping: true });

        const accessToken = signAccessToken(
          {
            userId: user._id.toString(),
            institutionId: user.institutionId.toString(),
            role: user.role,
            departmentId: user.departmentId?.toString(),
            educatorId: user.educatorId?.toString(),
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
        const emailCheck = await verifyEmail(email);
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
          ...(!isProduction ? { debugInviteToken: rawInviteToken } : {}),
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
                isDemo: institution.isDemo,
                expiresAt: institution.expiresAt,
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
  };
}
