import { validateEnv, EnvironmentValidationError } from '@chronosai/shared-types';
import fs from 'node:fs';

const requiredKeys = [
  'MONGODB_URI',
  'REDIS_URL',
  'JWT_ACCESS_SECRET',
  'JWT_REFRESH_SECRET',
  'CLIENT_URL',
  'SOLVER_URL',
];

const baseValidEnv: Record<string, string> = {
  NODE_ENV: 'test',
  PORT: '5000',
  MONGODB_URI: 'mongodb://localhost:27017/chronosai_test',
  REDIS_URL: 'redis://localhost:6379',
  JWT_ACCESS_SECRET: 'test-jwt-access-secret-minimum-32-chars-long!',
  JWT_REFRESH_SECRET: 'test-jwt-refresh-secret-minimum-32-chars-long!',
  CLIENT_URL: 'http://localhost:5173',
  SOLVER_URL: 'http://localhost:8000',
};

const results: Record<string, any> = {};

// Test valid
try {
  validateEnv(baseValidEnv);
  results['ALL_VALID'] = { status: 'PASS', message: 'Successfully validated full env' };
} catch (e: any) {
  results['ALL_VALID'] = { status: 'FAIL', error: e.message };
}

// Test each key missing
for (const key of requiredKeys) {
  const env = { ...baseValidEnv };
  delete env[key];
  try {
    validateEnv(env);
    results[`MISSING_${key}`] = { status: 'FAIL', message: `Did not fail when ${key} was missing` };
  } catch (e: any) {
    if (e instanceof EnvironmentValidationError) {
      results[`MISSING_${key}`] = {
        status: 'PASS',
        caught: true,
        errors: e.errors,
      };
    } else {
      results[`MISSING_${key}`] = { status: 'ERROR', error: e.message };
    }
  }
}

// Test weak JWT secret (< 32 chars)
try {
  const env = { ...baseValidEnv, JWT_ACCESS_SECRET: 'short-secret-under-32-chars' };
  validateEnv(env);
  results['SHORT_JWT_ACCESS_SECRET'] = { status: 'FAIL', message: 'Accepted weak JWT secret' };
} catch (e: any) {
  if (e instanceof EnvironmentValidationError) {
    results['SHORT_JWT_ACCESS_SECRET'] = {
      status: 'PASS',
      caught: true,
      errors: e.errors,
    };
  }
}

// Test invalid URL for SOLVER_URL
try {
  const env = { ...baseValidEnv, SOLVER_URL: 'not-a-valid-url' };
  validateEnv(env);
  results['INVALID_SOLVER_URL'] = { status: 'FAIL', message: 'Accepted invalid URL' };
} catch (e: any) {
  if (e instanceof EnvironmentValidationError) {
    results['INVALID_SOLVER_URL'] = {
      status: 'PASS',
      caught: true,
      errors: e.errors,
    };
  }
}

fs.writeFileSync('docs/audit/backend/evidence/env_failfast_results.json', JSON.stringify(results, null, 2));
console.log('Env fail-fast probe completed. Results saved to docs/audit/backend/evidence/env_failfast_results.json');
