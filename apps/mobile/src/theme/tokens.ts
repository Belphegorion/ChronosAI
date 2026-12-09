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
  accentCobaltText: string;
  emerald: string;
  emeraldSoft: string;
  amber: string;
  amberSoft: string;
  danger: string;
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
  textMuted: '#71717A',
  accentCobalt: '#2563EB',
  accentCobaltText: '#FFFFFF',
  emerald: '#059669',
  emeraldSoft: 'rgba(16, 185, 129, 0.12)',
  amber: '#D97706',
  amberSoft: 'rgba(245, 158, 11, 0.14)',
  danger: '#DC2626',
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
  accentCobalt: '#3B82F6',
  accentCobaltText: '#FFFFFF',
  emerald: '#10B981',
  emeraldSoft: 'rgba(16, 185, 129, 0.15)',
  amber: '#FBBF24',
  amberSoft: 'rgba(245, 158, 11, 0.16)',
  danger: '#F87171',
  dangerSoft: 'rgba(239, 68, 68, 0.16)',
  ctaBg: '#F4F4F5',
  ctaText: '#18181B',
};

export const RADII = {
  container: 12,
  card: 8,
  button: 6,
  badge: 4,
} as const;

export const MIN_TOUCH_TARGET = 44;

export const MONO_FONT_FAMILY = 'monospace';
