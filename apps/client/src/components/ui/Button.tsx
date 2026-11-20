import React from 'react';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
  isLoading?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      children,
      className = '',
      variant = 'secondary',
      size = 'md',
      isLoading = false,
      disabled,
      type = 'button',
      ...props
    },
    ref
  ) => {
    // Base styles: Emil Kowalski spring physics + strict 6px radius (DESIGN.md §5)
    const baseClasses =
      'tactile-button inline-flex items-center justify-center font-semibold rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 dark:focus-visible:ring-zinc-600 disabled:opacity-50 disabled:pointer-events-none select-none';

    // Touch-safe sizes: 44px minimum touch height on mobile
    const sizeClasses = {
      sm: 'min-h-[44px] sm:min-h-[36px] px-3 py-1.5 text-xs gap-1.5',
      md: 'min-h-[44px] px-4 py-2 text-xs sm:text-sm gap-2',
      lg: 'min-h-[48px] px-6 py-2.5 text-sm gap-2.5',
    }[size];

    // Monotone high-contrast variants
    const variantClasses = {
      primary: 'bg-primary text-canvas hover:opacity-90 shadow-xs',
      secondary:
        'border border-hairline bg-surface text-primary hover:bg-elevated hover:border-strong',
      ghost: 'text-secondary hover:text-primary hover:bg-elevated',
      danger:
        'border border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-400 hover:bg-red-500/20',
    }[variant];

    return (
      <button
        ref={ref}
        type={type}
        disabled={disabled || isLoading}
        className={`${baseClasses} ${sizeClasses} ${variantClasses} ${className}`}
        {...props}
      >
        {children}
      </button>
    );
  }
);

Button.displayName = 'Button';
