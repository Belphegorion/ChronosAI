import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import appConfigFn from '../app.config';

describe('MOB-02, MOB-07 & MOB-19: App Store & Play Store Manifest Security & Assets', () => {
  const cfg = appConfigFn({
    config: {} as any,
    projectRoot: path.resolve(__dirname, '..'),
    staticConfigPath: '',
    packageJsonPath: path.resolve(__dirname, '../package.json'),
  });

  it('declares iOS camera, photo library, Face ID, and remote-notification background mode keys', () => {
    const plist = cfg.ios?.infoPlist as Record<string, any>;
    expect(plist.NSCameraUsageDescription).toBeTruthy();
    expect(plist.NSPhotoLibraryUsageDescription).toBeTruthy();
    expect(plist.NSFaceIDUsageDescription).toBeTruthy();
    expect(plist.UIBackgroundModes).toContain('remote-notification');
    expect(plist.ITSAppUsesNonExemptEncryption).toBe(false);
  });

  it('disables Android allowBackup, allows tablet landscape orientation, and configures valid store icon/splash assets', () => {
    expect(cfg.android?.allowBackup).toBe(false);
    expect(cfg.orientation).toBe('default');
    expect(cfg.ios?.supportsTablet).toBe(true);

    const mobileRoot = path.resolve(__dirname, '..');
    expect(cfg.icon).toBe('./assets/icon.png');
    expect(cfg.splash?.image).toBe('./assets/splash-icon.png');
    expect(cfg.android?.adaptiveIcon?.foregroundImage).toBe('./assets/adaptive-icon.png');

    expect(fs.existsSync(path.join(mobileRoot, 'assets/icon.png'))).toBe(true);
    expect(fs.existsSync(path.join(mobileRoot, 'assets/splash-icon.png'))).toBe(true);
    expect(fs.existsSync(path.join(mobileRoot, 'assets/adaptive-icon.png'))).toBe(true);

    const pickerPlugin = (cfg.plugins || []).find(
      (p: any) => Array.isArray(p) && p[0] === 'expo-image-picker'
    ) as [string, Record<string, any>] | undefined;
    expect(pickerPlugin?.[1]?.microphonePermission).toBe(false);
  });
});
