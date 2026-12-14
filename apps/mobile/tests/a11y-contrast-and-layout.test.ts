import { describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

vi.mock('react-native', () => ({
  Platform: {
    OS: 'ios',
    select: (obj: Record<string, any>) => obj.ios ?? obj.default,
  },
}));

import { DARK_PALETTE, LIGHT_PALETTE, MIN_TOUCH_TARGET, getMonoFontFamily } from '../src/theme/tokens';
import { MONO_FONT_FAMILY } from '../src/theme/platformFonts';

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const num = parseInt(clean, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function rgbaOverBg(rgba: string, bgHex: string): [number, number, number] {
  const m = /rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+))?\)/.exec(rgba);
  if (!m) return hexToRgb(rgba);
  const [r, g, b] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const a = m[4] !== undefined ? Number(m[4]) : 1;
  const [br, bg, bb] = hexToRgb(bgHex);
  return [
    Math.round(r * a + br * (1 - a)),
    Math.round(g * a + bg * (1 - a)),
    Math.round(b * a + bb * (1 - a)),
  ];
}

function blendHex(rgba: string, bgHex: string): string {
  const [r, g, b] = rgbaOverBg(rgba, bgHex);
  return `#${[r, g, b].map((x) => x.toString(16).padStart(2, '0')).join('')}`;
}

function contrastRatio(fg: string, bgHex: string): number {
  const lum = ([r, g, b]: [number, number, number]) => {
    const lin = [r, g, b].map((v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
  };
  const l1 = lum(fg.startsWith('#') ? hexToRgb(fg) : rgbaOverBg(fg, bgHex));
  const l2 = lum(hexToRgb(bgHex));
  const [hi, lo] = l1 > l2 ? [l1, l2] : [l2, l1];
  return Number(((hi + 0.05) / (lo + 0.05)).toFixed(2));
}

describe('MOB-12, MOB-16 & MOB-17: WCAG AA Contrast, Touch Targets, Keyboard & Accessibility', () => {
  it('passes WCAG AA >= 4.5:1 across all 30 color pairs in both LIGHT_PALETTE and DARK_PALETTE', () => {
    for (const palette of [LIGHT_PALETTE, DARK_PALETTE]) {
      const pairs: Array<[string, string, string]> = [
        ['textPrimary/canvas', palette.textPrimary, palette.canvas],
        ['textPrimary/surface', palette.textPrimary, palette.surface],
        ['textSecondary/surface', palette.textSecondary, palette.surface],
        ['textSecondary/elevated', palette.textSecondary, palette.elevated],
        ['textMuted/surface', palette.textMuted, palette.surface],
        ['textMuted/elevated', palette.textMuted, palette.elevated],
        ['accentCobalt/surface', palette.accentCobalt, palette.surface],
        ['#FFFFFF/cobaltFill', '#FFFFFF', palette.cobaltFill],
        ['#FFFFFF/dangerFill', '#FFFFFF', palette.dangerFill],
        ['ctaText/ctaBg', palette.ctaText, palette.ctaBg],
        ['accentCobalt/cobaltSoft', palette.accentCobalt, blendHex(palette.cobaltSoft, palette.surface)],
        ['emerald/emeraldSoft', palette.emerald, blendHex(palette.emeraldSoft, palette.surface)],
        ['amber/amberSoft', palette.amber, blendHex(palette.amberSoft, palette.surface)],
        ['danger/dangerSoft', palette.danger, blendHex(palette.dangerSoft, palette.surface)],
        ['#FFFFFF/cobaltFill chip', '#FFFFFF', palette.cobaltFill],
      ];
      for (const [label, fg, bg] of pairs) {
        const ratio = contrastRatio(fg, bg);
        expect(ratio, `${palette.mode} ${label} (${fg} on ${bg})`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('enforces >= 44pt/48dp touch targets, Menlo iOS monospace, Reduce Motion, and KeyboardAvoidingView', () => {
    expect(MIN_TOUCH_TARGET).toBeGreaterThanOrEqual(44);
    expect(getMonoFontFamily('ios')).toBe('Menlo');
    expect(getMonoFontFamily('android')).toBe('monospace');
    expect(MONO_FONT_FAMILY).toBe('Menlo');

    const srcRoot = path.resolve(__dirname, '../src');
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')) files.push(full);
      }
    };
    walk(srcRoot);

    for (const file of files) {
      const txt = fs.readFileSync(file, 'utf8');
      expect(txt, file).not.toMatch(/minHeight:\s*(?:[1-3]?\d|4[0-3])\b/);
    }

    const fpSrc = fs.readFileSync(path.join(srcRoot, 'screens/ForcePasswordChangeScreen.tsx'), 'utf8');
    const leaveSrc = fs.readFileSync(path.join(srcRoot, 'screens/LeaveScreen.tsx'), 'utf8');
    const alertsSrc = fs.readFileSync(path.join(srcRoot, 'screens/AlertsProfileScreen.tsx'), 'utf8');
    const headerSrc = fs.readFileSync(path.join(srcRoot, 'components/ChronosComponents.tsx'), 'utf8');
    const appSrc = fs.readFileSync(path.join(srcRoot, 'App.tsx'), 'utf8');

    expect(fpSrc).toContain('KeyboardAvoidingView');
    expect(leaveSrc).toContain('KeyboardAvoidingView');
    expect(alertsSrc).toContain('KeyboardAvoidingView');
    expect(leaveSrc).toContain('useReduceMotion');
    expect(alertsSrc).toContain('useReduceMotion');
    expect(headerSrc).not.toContain('numberOfLines={1}');
    expect(appSrc).not.toContain('numberOfLines={1}');
  });
});
