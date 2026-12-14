export type ThemePreference = 'light' | 'dark' | 'system';

export interface ChronosPalette {
  mode: 'light' | 'dark';
  canvas: string;
  surface: string;
  elevated: string;
  borderHairline: string;
  borderStrong: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  accentCobalt: string;
  cobaltFill: string;
  cobaltSoft: string;
  accentCobaltText: string;
  emerald: string;
  emeraldSoft: string;
  amber: string;
  amberSoft: string;
  danger: string;
  dangerFill: string;
  dangerSoft: string;
  ctaBg: string;
  ctaText: string;
}

export const LIGHT_PALETTE: ChronosPalette = {
  mode: 'light',
  canvas: '#FAFAFA',
  surface: '#FFFFFF',
  elevated: '#F4F4F5',
  borderHairline: '#E4E4E7',
  borderStrong: '#D4D4D8',
  textPrimary: '#18181B',
  textSecondary: '#52525B',
  textMuted: '#575760',
  accentCobalt: '#1D4ED8',
  cobaltFill: '#1D4ED8',
  cobaltSoft: 'rgba(29, 78, 216, 0.12)',
  accentCobaltText: '#FFFFFF',
  emerald: '#047857',
  emeraldSoft: 'rgba(16, 185, 129, 0.12)',
  amber: '#92400E',
  amberSoft: 'rgba(245, 158, 11, 0.14)',
  danger: '#B91C1C',
  dangerFill: '#B91C1C',
  dangerSoft: 'rgba(239, 68, 68, 0.10)',
  ctaBg: '#18181B',
  ctaText: '#FAFAFA',
};

export const DARK_PALETTE: ChronosPalette = {
  mode: 'dark',
  canvas: '#121215',
  surface: '#16161A',
  elevated: '#1E1E24',
  borderHairline: '#27272A',
  borderStrong: '#3F3F46',
  textPrimary: '#FAFAFA',
  textSecondary: '#D4D4D8',
  textMuted: '#A1A1AA',
  accentCobalt: '#60A5FA',
  cobaltFill: '#1D4ED8',
  cobaltSoft: 'rgba(59, 130, 246, 0.18)',
  accentCobaltText: '#FFFFFF',
  emerald: '#34D399',
  emeraldSoft: 'rgba(16, 185, 129, 0.16)',
  amber: '#FBBF24',
  amberSoft: 'rgba(245, 158, 11, 0.16)',
  danger: '#FCA5A5',
  dangerFill: '#B91C1C',
  dangerSoft: 'rgba(239, 68, 68, 0.18)',
  ctaBg: '#F4F4F5',
  ctaText: '#18181B',
};

export const RADII = {
  container: 12,
  card: 8,
  button: 6,
  badge: 4,
} as const;

export const MIN_TOUCH_TARGET = 48;

export function getMonoFontFamily(platformOs: string): string {
  return platformOs === 'ios' ? 'Menlo' : 'monospace';
}
