import { describe, it, expect } from 'vitest';
import { validateEnv, EnvironmentValidationError } from '../src/index.js';

describe('validateEnv (Fail-Fast Environment Validation)', () => {
  const validMockEnv = {
    NODE_ENV: 'test',
    PORT: '5000',
    MONGODB_URI: 'mongodb://localhost:27017/chronosai_test',
    REDIS_URL: 'redis://localhost:6379',
    JWT_ACCESS_SECRET: 'super-secure-jwt-access-secret-minimum-32-chars-long!',
    JWT_REFRESH_SECRET: 'super-secure-jwt-refresh-secret-minimum-32-chars-long!',
    CLIENT_URL: 'http://localhost:5173',
    SOLVER_URL: 'http://localhost:8000',
  };

  it('successfully validates a complete environment object', () => {
    const config = validateEnv(validMockEnv);
    expect(config.NODE_ENV).toBe('test');
    expect(config.PORT).toBe(5000);
    expect(config.MONGODB_URI).toBe('mongodb://localhost:27017/chronosai_test');
  });

  it('fails fast when MONGODB_URI is missing', () => {
    const { MONGODB_URI: _, ...incomplete } = validMockEnv;
    expect(() => validateEnv(incomplete)).toThrow(EnvironmentValidationError);
  });

  it('fails fast when REDIS_URL is malformed', () => {
    const invalidRedis = { ...validMockEnv, REDIS_URL: 'http://not-a-redis-url' };
    expect(() => validateEnv(invalidRedis)).toThrow(EnvironmentValidationError);
  });

  it('fails fast when JWT secrets are under 32 characters', () => {
    const weakSecret = { ...validMockEnv, JWT_ACCESS_SECRET: 'short-secret' };
    expect(() => validateEnv(weakSecret)).toThrow(EnvironmentValidationError);
  });

  it('fails fast when CLIENT_URL is not a valid URL', () => {
    const invalidUrl = { ...validMockEnv, CLIENT_URL: 'not-a-valid-url' };
    expect(() => validateEnv(invalidUrl)).toThrow(EnvironmentValidationError);
  });

  it('normalizes ENABLE_DNS_MX_CHECK safely without disabling on empty or uppercase strings', () => {
    expect(validateEnv(validMockEnv).ENABLE_DNS_MX_CHECK).toBeUndefined();
    expect(validateEnv({ ...validMockEnv, ENABLE_DNS_MX_CHECK: '' }).ENABLE_DNS_MX_CHECK).toBeUndefined();
    expect(validateEnv({ ...validMockEnv, ENABLE_DNS_MX_CHECK: 'TRUE' }).ENABLE_DNS_MX_CHECK).toBe(true);
    expect(validateEnv({ ...validMockEnv, ENABLE_DNS_MX_CHECK: 'false' }).ENABLE_DNS_MX_CHECK).toBe(false);
    expect(validateEnv({ ...validMockEnv, ENABLE_DNS_MX_CHECK: 'FALSE' }).ENABLE_DNS_MX_CHECK).toBe(false);
  });
});
