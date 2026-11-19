import { Router } from 'express';
import type { EnvConfig } from '@chronosai/shared-types';
import { createAuthController } from '../controllers/authController.js';
import { authenticate } from '../middleware/auth.js';
import { createAuthRateLimiters } from '../middleware/rateLimiters.js';

export function createAuthRouter(config: EnvConfig): Router {
  const router = Router();
  const controller = createAuthController(config);
  const { loginLimiter, signupLimiter } = createAuthRateLimiters(config);

  // Public Endpoints
  router.post('/signup', signupLimiter, controller.signup);
  router.post('/login', loginLimiter, controller.login);
  router.post('/refresh', controller.refresh);
  router.post('/logout', controller.logout);
  router.post('/forgot-password', loginLimiter, controller.forgotPassword);
  router.post('/reset-password', controller.resetPassword);
  router.post('/verify-email', controller.verifyEmail);

  // Authenticated Endpoints
  router.get('/me', authenticate(config), controller.me);

  return router;
}
