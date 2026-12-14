import type { JSX, SVGProps } from 'react';
import { cn } from '@/lib/utils';

export interface BrandLogoProps extends SVGProps<SVGSVGElement> {
  /**
   * Presentation variant:
   * - 'mark': Minimalist A² architectural square monogram (scales cleanly with currentColor)
   * - 'tile': High-contrast architectural monolith tile wrapping the A² emblem
   * - 'full': The complete mark with "Asquare (A²)" wordmark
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
    mark: 'h-4 w-4',
    tile: 'h-6 w-6 p-1',
  },
  sm: {
    mark: 'h-5 w-5',
    tile: 'h-7 w-7 p-1',
  },
  md: {
    mark: 'h-6 w-6',
    tile: 'h-9 w-9 p-1.5',
  },
  lg: {
    mark: 'h-8 w-8',
    tile: 'h-11 w-11 p-2',
  },
  xl: {
    mark: 'h-12 w-12',
    tile: 'h-16 w-16 p-2.5',
  },
};

/**
 * Precision A² architectural monolith mark (1:1 geometry).
 * Renders the hairline square enclosure, bold geometric "A", and superscript "²".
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
      viewBox="0 0 64 64"
      fill={fillColor}
      fillRule="evenodd"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={cn('shrink-0 aspect-square', className)}
      {...props}
    >
      <path d="M4 4H60V60H4V4ZM6.5 6.5V57.5H57.5V6.5H6.5Z" />
      <path d="M26.2 16H29.2L41.2 48H36.5L33.5 40H21.9L18.9 48H14.2L26.2 16ZM23.4 36H32L27.7 24.2L23.4 36Z" />
      <path d="M40 20.2C40 17.7 41.9 16 44.7 16C47.4 16 49.3 17.6 49.3 19.8C49.3 21.6 48.1 22.9 45.9 24.4L43.4 26.1H49.8V28.5H40V26.4L44.4 23.1C46 21.9 46.8 21 46.8 19.9C46.8 18.7 46 18 44.8 18C43.5 18 42.7 18.8 42.6 20.2H40Z" />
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
            ? 'bg-[#0A0B0D] text-[#F5F4F0] border-zinc-800'
            : mode === 'light'
            ? 'bg-white text-black border-zinc-200'
            : 'bg-white dark:bg-[#0A0B0D] text-black dark:text-[#F5F4F0] border-zinc-200 dark:border-zinc-800',
          sizeClasses[size].tile,
          className
        )}
      >
        <BrandMark mode={mode} className="h-full w-full" {...props} />
      </div>
    );
  }

  // variant === 'full'
  return (
    <div className={cn('inline-flex items-center gap-2.5', className)}>
      <BrandLogo variant="tile" mode={mode} size={size} />
      <span className="font-heading font-extrabold tracking-tight text-primary">
        Asquare
      </span>
    </div>
  );
}
