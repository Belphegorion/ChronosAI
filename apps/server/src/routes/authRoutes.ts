import { Router } from 'express';
import type { EnvConfig } from '@chronosai/shared-types';
import { createAuthController } from '../controllers/authController.js';
import { authenticate, optionalAuthenticate, requireRole } from '../middleware/auth.js';
import { createAuthRateLimiters, type RateLimiterOptions } from '../middleware/rateLimiters.js';

export function createAuthRouter(config: EnvConfig, rateLimiterOptions?: RateLimiterOptions): Router {
  const router = Router();
  const controller = createAuthController(config);
  const { loginLimiter, accountLoginLimiter, signupLimiter, inviteLimiter } = createAuthRateLimiters(
    config,
    rateLimiterOptions
  );

  // Public Endpoints
  router.get('/institution-preview', loginLimiter, controller.institutionPreview);
  router.post('/signup', signupLimiter, controller.signup);
  router.post('/login', loginLimiter, accountLoginLimiter, controller.login);
  router.post('/refresh', controller.refresh);
  router.post('/logout', optionalAuthenticate(config), controller.logout);
  router.post('/forgot-password', loginLimiter, controller.forgotPassword);
  router.post('/reset-password', controller.resetPassword);
  router.post('/verify-email', controller.verifyEmail);

  // Authenticated Endpoints
  router.get('/me', authenticate(config), controller.me);
  router.post('/change-password', authenticate(config), controller.changePassword);
  router.get('/sessions', authenticate(config), controller.listSessions);
  router.delete('/sessions/:deviceId', authenticate(config), controller.revokeSession);
  router.post('/devices/push-token', authenticate(config), controller.registerPushToken);
  router.post('/account/deletion-request', authenticate(config), controller.requestAccountDeletion);
  router.get('/users', authenticate(config), requireRole('ADMIN'), controller.getUsers);
  router.post('/invite', authenticate(config), requireRole('ADMIN'), inviteLimiter, controller.invite);

  return router;
}
