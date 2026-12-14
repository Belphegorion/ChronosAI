import { describe, it, expect } from 'vitest';
import {
  computeSlotTimeWindow,
  TeacherPasswordSchema,
  validateTeacherPasswordContext,
} from '@chronosai/shared-types';
import { DARK_PALETTE, LIGHT_PALETTE, MIN_TOUCH_TARGET } from '../src/theme/tokens';

describe('Asquare (A²) Mobile Tokens, Security Rules & Offline Calculation Parity', () => {
  it('enforces >= 44px touch target floor and high-contrast light/dark DESIGN.md palettes', () => {
    expect(MIN_TOUCH_TARGET).toBeGreaterThanOrEqual(44);
    expect(LIGHT_PALETTE.canvas).toBe('#FAFAFA');
    expect(LIGHT_PALETTE.textPrimary).toBe('#18181B');
    expect(DARK_PALETTE.canvas).toBe('#121215');
    expect(DARK_PALETTE.textPrimary).toBe('#FAFAFA');
  });

  it('computes identical slot clock ranges on mobile offline cache using @chronosai/shared-types', () => {
    const win = computeSlotTimeWindow(
      {
        dayStart: '09:00',
        slotMinutes: 60,
        breaks: [{ afterSlot: 4, minutes: 60, label: 'Lunch Recess' }],
      },
      4,
      2
    );
    expect(win.rangeLabel).toBe('14:00-16:00');
  });

  it('enforces NIST teacher passphrase rules and context rejection offline before server call', () => {
    expect(TeacherPasswordSchema.safeParse('campus oak 2027').success).toBe(true);
    const bad = validateTeacherPasswordContext('ananya@apex.edu 2027', {
      name: 'Prof. Ananya Sharma',
      email: 'ananya@apex.edu',
      institutionCode: 'APEX',
    });
    expect(bad.valid).toBe(false);
  });
});
