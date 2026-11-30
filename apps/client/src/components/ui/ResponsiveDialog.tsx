import React, { useEffect } from 'react';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';

export interface ResponsiveDialogProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  className?: string;
  maxWidth?: string;
}

export const ResponsiveDialog: React.FC<ResponsiveDialogProps> = ({
  isOpen,
  onClose,
  title,
  description,
  children,
  className = '',
  maxWidth = 'sm:max-w-lg',
}) => {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    if (isOpen) {
      document.body.style.overflow = 'hidden';
      window.addEventListener('keydown', handleKeyDown);
    }
    return () => {
      document.body.style.overflow = '';
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="dialog-title"
      aria-describedby={description ? 'dialog-description' : undefined}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        data-lenis-prevent
        className={`w-full max-h-[90dvh] overflow-y-auto rounded-t-xl sm:rounded-lg border border-hairline bg-surface p-5 pb-[max(1.25rem,env(safe-area-inset-bottom,0px))] shadow-2xl transition-opacity duration-200 sm:w-full ${maxWidth} ${className}`}
      >
        {/* Mobile grab handle */}
        <div className="flex justify-center sm:hidden pb-2" aria-hidden="true">
          <div className="h-1 w-10 rounded-full bg-border" />
        </div>

        {/* Header */}
        <div className="flex items-start justify-between border-b border-hairline pb-3">
          <div>
            <h2 id="dialog-title" className="font-mono text-sm font-semibold uppercase tracking-wider text-primary">
              {title}
            </h2>
            {description && (
              <p id="dialog-description" className="mt-1 text-xs text-muted">
                {description}
              </p>
            )}
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onClose}
            aria-label="Close dialog"
            className="flex h-11 w-11 min-h-[44px] min-w-[44px] items-center justify-center rounded-md text-muted transition-colors hover:bg-elevated hover:text-primary border-transparent"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>

        {/* Content */}
        <div className="pt-4">{children}</div>
      </div>
    </div>
  );
};
