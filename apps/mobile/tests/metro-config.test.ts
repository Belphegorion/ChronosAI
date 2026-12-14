import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { createRequire } from 'node:module';
import appConfigFn from '../app.config';

const require = createRequire(import.meta.url);

describe('MOB-01 & MOB-06: Metro ESM Resolution & Expo Platform Config', () => {
  it('resolves @chronosai/shared-types ESM .js relative imports to .ts files in Metro', () => {
    const metroConfig = require('../metro.config.js');
    expect(Array.isArray(metroConfig.watchFolders)).toBe(true);
    expect(metroConfig.watchFolders.some((p: string) => p.includes('shared-types'))).toBe(true);

    const sharedTypesIndex = path.resolve(
      __dirname,
      '../../../packages/shared-types/src/index.ts'
    );
    let capturedModuleName = '';
    const fakeContext = {
      originModulePath: sharedTypesIndex,
      resolveRequest: (_ctx: any, mod: string) => {
        capturedModuleName = mod;
        return { type: 'sourceFile', filePath: mod };
      },
    };

    metroConfig.resolver.resolveRequest(fakeContext, './dateKeys.js', 'ios');
    expect(capturedModuleName).toBe('./dateKeys.ts');
  });

  it('restricts resolved Expo platforms to ios and android so --platform all does not require react-native-web', () => {
    const cfg = appConfigFn({
      config: {} as any,
      projectRoot: path.resolve(__dirname, '..'),
      staticConfigPath: '',
      packageJsonPath: path.resolve(__dirname, '../package.json'),
    });
    expect(cfg.platforms).toEqual(['ios', 'android']);
  });
});
