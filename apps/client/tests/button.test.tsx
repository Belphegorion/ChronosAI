import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { Button } from '../src/components/ui/button';
import Demo from '../src/components/ui/demo';

describe('Base UI + CVA Button Component', () => {
  it('renders with default props and text content', () => {
    render(<Button>Click me</Button>);
    const button = screen.getByRole('button', { name: /click me/i });
    expect(button).toBeInTheDocument();
    expect(button.className).toContain('bg-primary');
    expect(button.className).toContain('text-primary-foreground');
  });

  it('renders outline variant correctly', () => {
    render(<Button variant="outline">Outline Button</Button>);
    const button = screen.getByRole('button', { name: /outline button/i });
    expect(button.className).toContain('border-input');
    expect(button.className).toContain('bg-popover');
  });

  it('renders xl size correctly', () => {
    render(<Button size="xl">Large Button</Button>);
    const button = screen.getByRole('button', { name: /large button/i });
    expect(button.className).toContain('h-11');
    expect(button.className).toContain('text-lg');
  });

  it('handles click events when enabled', () => {
    const handleClick = vi.fn();
    render(<Button onClick={handleClick}>Action</Button>);
    const button = screen.getByRole('button', { name: /action/i });
    fireEvent.click(button);
    expect(handleClick).toHaveBeenCalledTimes(1);
  });

  it('prevents click events when disabled', () => {
    const handleClick = vi.fn();
    render(<Button disabled onClick={handleClick}>Disabled</Button>);
    const button = screen.getByRole('button', { name: /disabled/i });
    expect(button).toBeDisabled();
    fireEvent.click(button);
    expect(handleClick).not.toHaveBeenCalled();
  });

  it('merges custom className without overriding fundamental properties', () => {
    render(<Button className="custom-test-class">Custom</Button>);
    const button = screen.getByRole('button', { name: /custom/i });
    expect(button.className).toContain('custom-test-class');
  });

  it('renders Demo component with Button showcase', () => {
    render(<Demo />);
    const buttons = screen.getAllByRole('button');
    expect(buttons.length).toBe(2);
    expect(screen.getByRole('button', { name: /^Button$/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Secondary$/i })).toBeInTheDocument();
  });
});
