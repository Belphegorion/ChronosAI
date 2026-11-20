import React from 'react';

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: 'neutral' | 'success' | 'warning' | 'danger' | 'accent';
  size?: 'sm' | 'md';
}

export const Badge: React.FC<BadgeProps> = ({
  children,
  className = '',
  variant = 'neutral',
  size = 'md',
  ...props
}) => {
  // Strict architectural precision: rounded 4px (DESIGN.md §5)
  const baseClasses =
    'inline-flex items-center font-mono font-medium rounded uppercase tracking-wider select-none';

  const sizeClasses = {
    sm: 'px-1.5 py-0.5 text-3xs leading-none',
    md: 'px-2 py-0.5 text-2xs leading-tight',
  }[size];

  const variantClasses = {
    neutral: 'border border-hairline bg-surface text-secondary',
    success:
      'border border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-bold',
    warning:
      'border border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400 font-bold',
    danger:
      'border border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-400 font-bold',
    accent:
      'border border-blue-500/30 bg-blue-500/10 text-blue-600 dark:text-blue-400 font-bold',
  }[variant];

  return (
    <span className={`${baseClasses} ${sizeClasses} ${variantClasses} ${className}`} {...props}>
      {children}
    </span>
  );
};
