import React from 'react';
import { ChevronDown } from 'lucide-react';

export interface AccordionItemProps {
  id: string;
  title: string;
  children: React.ReactNode;
  defaultOpen?: boolean;
  className?: string;
}

export const AccordionItem: React.FC<AccordionItemProps> = ({
  id,
  title,
  children,
  defaultOpen = false,
  className = '',
}) => {
  return (
    <details
      id={id}
      open={defaultOpen}
      className={`group border border-hairline bg-surface rounded-md overflow-hidden transition-colors cursor-pointer ${className}`}
    >
      <summary className="flex w-full items-center justify-between gap-3 p-4 text-left font-mono text-xs uppercase tracking-wider text-primary transition-colors hover:bg-elevated/40 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring min-h-[44px] list-none select-none">
        <span className="font-semibold">{title}</span>
        <ChevronDown
          className="h-4 w-4 shrink-0 text-muted transition-transform duration-200 group-open:rotate-180 group-open:text-primary"
          aria-hidden="true"
        />
      </summary>
      <div className="border-t border-hairline p-4 text-xs font-sans text-secondary leading-relaxed cursor-auto">
        {children}
      </div>
    </details>
  );
};

export interface AccordionProps {
  items: {
    id: string;
    title: string;
    content: React.ReactNode;
  }[];
  className?: string;
}

export const Accordion: React.FC<AccordionProps> = ({ items, className = '' }) => {
  return (
    <div className={`space-y-2.5 ${className}`}>
      {items.map((item) => (
        <AccordionItem key={item.id} id={item.id} title={item.title}>
          {item.content}
        </AccordionItem>
      ))}
    </div>
  );
};
