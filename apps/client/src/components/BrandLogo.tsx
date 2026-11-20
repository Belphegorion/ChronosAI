import type { JSX, SVGProps } from 'react';
import { cn } from '@/lib/utils';

export interface BrandLogoProps extends SVGProps<SVGSVGElement> {
  /**
   * Presentation variant:
   * - 'mark': Just the 3 geometric bars with transparent background (scales with currentColor)
   * - 'tile': The 3 bars housed inside a high-contrast rounded architectural tile (dark in dark mode, light in light mode)
   * - 'full': The complete mark with "ChronosAI" wordmark
   */
  variant?: 'mark' | 'tile' | 'full';
  /**
   * Explicit theme mode override. Defaults to 'auto' (adapts to current system/app theme).
   */
  mode?: 'auto' | 'light' | 'dark';
  /**
   * Predefined sizing presets or custom via className
   */
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
}

const sizeClasses = {
  xs: {
    mark: 'h-3.5 w-auto',
    tile: 'h-6 w-6 p-1',
  },
  sm: {
    mark: 'h-4.5 w-auto',
    tile: 'h-7 w-7 p-1.5',
  },
  md: {
    mark: 'h-6 w-auto',
    tile: 'h-9 w-9 p-2',
  },
  lg: {
    mark: 'h-8 w-auto',
    tile: 'h-11 w-11 p-2.5',
  },
  xl: {
    mark: 'h-12 w-auto',
    tile: 'h-16 w-16 p-3.5',
  },
};

/**
 * Precision 3-bar brand mark (aspect ratio 126:312).
 * Exact vector replication of the ChronosAI mark:
 * - Bar 1: x=0, y=45.5, w=21, h=221
 * - Bar 2: x=52.5, y=90, w=21, h=132
 * - Bar 3: x=105, y=0, w=21, h=312
 */
export function BrandMark({
  className,
  mode = 'auto',
  ...props
}: SVGProps<SVGSVGElement> & { mode?: 'auto' | 'light' | 'dark' }) {
  const fillColor =
    mode === 'dark'
      ? '#ffffff'
      : mode === 'light'
      ? '#000000'
      : 'currentColor';

  return (
    <svg
      viewBox="0 0 126 312"
      fill={fillColor}
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={cn('shrink-0 aspect-[126/312]', className)}
      {...props}
    >
      <rect x="0" y="45.5" width="21" height="221" />
      <rect x="52.5" y="90" width="21" height="132" />
      <rect x="105" y="0" width="21" height="312" />
    </svg>
  );
}

/**
 * Universal BrandLogo component supporting light/dark themes, standalone mark,
 * high-contrast architectural tile, and full logo lockup.
 */
export function BrandLogo({
  variant = 'mark',
  mode = 'auto',
  size = 'md',
  className,
  ...props
}: BrandLogoProps): JSX.Element {
  if (variant === 'mark') {
    return (
      <BrandMark
        mode={mode}
        className={cn(sizeClasses[size].mark, className)}
        {...props}
      />
    );
  }

  if (variant === 'tile') {
    return (
      <div
        className={cn(
          'inline-flex shrink-0 items-center justify-center rounded-lg transition-colors border shadow-xs',
          mode === 'dark'
            ? 'bg-black text-white border-zinc-800'
            : mode === 'light'
            ? 'bg-white text-black border-zinc-200'
            : 'bg-white dark:bg-black text-black dark:text-white border-zinc-200 dark:border-zinc-800',
          sizeClasses[size].tile,
          className
        )}
      >
        <BrandMark mode={mode} className="h-full w-auto" {...props} />
      </div>
    );
  }

  // variant === 'full'
  return (
    <div className={cn('inline-flex items-center gap-2.5', className)}>
      <BrandLogo variant="tile" mode={mode} size={size} />
      <span className="font-heading font-extrabold tracking-tight text-primary">
        ChronosAI
      </span>
    </div>
  );
}
