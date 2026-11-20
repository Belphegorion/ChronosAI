import React from 'react';
import { Button } from '@/components/ui/button';

export interface SegmentedOption<T extends string = string> {
  id: T;
  label: string;
  badge?: string | number;
  icon?: React.ComponentType<{ className?: string }>;
}

export interface SegmentedControlProps<T extends string = string> {
  options: SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
  size?: 'sm' | 'md';
  'aria-label'?: string;
}

/**
 * SegmentedControl — Adapted from OriginKit charcoal-shuttle pattern.
 * High-precision segmented pill switcher on a recessed elevated track with tactile press responses.
 */
export function SegmentedControl<T extends string = string>({
  options,
  value,
  onChange,
  className = '',
  size = 'md',
  'aria-label': ariaLabel = 'Segmented options',
}: SegmentedControlProps<T>) {
  const itemHeightClass =
    size === 'sm'
      ? 'min-h-[44px] sm:min-h-[32px] px-2.5 py-1 text-xs'
      : 'min-h-[44px] sm:min-h-[36px] px-3.5 py-1.5 text-xs font-semibold';

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={`inline-flex items-center rounded-lg border border-hairline bg-elevated p-1 ${className}`}
    >
      {options.map((opt) => {
        const isSelected = opt.id === value;
        const Icon = opt.icon;

        return (
          <Button
            key={opt.id}
            type="button"
            role="tab"
            aria-selected={isSelected}
            variant={isSelected ? 'secondary' : 'ghost'}
            size="sm"
            onClick={() => onChange(opt.id)}
            className={`relative inline-flex items-center justify-center space-x-1.5 rounded-md transition-colors ${itemHeightClass} ${
              isSelected
                ? 'bg-canvas text-primary font-bold shadow-xs border border-hairline'
                : 'text-muted hover:text-primary font-medium border-transparent'
            }`}
          >
            {Icon && <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
            <span className="whitespace-nowrap">{opt.label}</span>
            {opt.badge !== undefined && (
              <span
                className={`ml-1 rounded px-1.5 py-0.2 font-mono text-3xs uppercase ${
                  isSelected
                    ? 'bg-primary text-canvas font-bold'
                    : 'bg-surface text-muted border border-hairline'
                }`}
              >
                {opt.badge}
              </span>
            )}
          </Button>
        );
      })}
    </div>
  );
}
