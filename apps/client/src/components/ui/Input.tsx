import React from 'react';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  sizeVariant?: 'compact' | 'standard';
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className = '', sizeVariant = 'standard', type = 'text', ...props }, ref) => {
    // iOS Safari Auto-Zoom Defense: text-base on mobile, scaling to text-xs on desktop
    const sizeClasses = {
      compact: 'min-h-[44px] sm:min-h-[34px] px-2.5 py-1 text-base sm:text-xs',
      standard: 'min-h-[44px] px-3.5 py-2 text-base sm:text-sm',
    }[sizeVariant];

    return (
      <input
        ref={ref}
        type={type}
        className={`w-full rounded-md border border-hairline bg-surface text-primary placeholder:text-muted transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 dark:focus-visible:ring-zinc-600 disabled:opacity-50 ${sizeClasses} ${className}`}
        {...props}
      />
    );
  }
);

Input.displayName = 'Input';
