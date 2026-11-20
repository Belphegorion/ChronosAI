import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { BrandLogo, BrandMark } from '../src/components/BrandLogo';

describe('BrandLogo & BrandMark Component Suite', () => {
  it('renders BrandMark with the exact 3 geometric vertical bars', () => {
    const { container } = render(<BrandMark data-testid="brand-mark" />);
    const svg = screen.getByTestId('brand-mark');
    expect(svg).toBeInTheDocument();
    expect(svg).toHaveAttribute('viewBox', '0 0 126 312');

    const rects = container.querySelectorAll('rect');
    expect(rects).toHaveLength(3);

    // Bar 1 (left)
    expect(rects[0]).toHaveAttribute('x', '0');
    expect(rects[0]).toHaveAttribute('y', '45.5');
    expect(rects[0]).toHaveAttribute('width', '21');
    expect(rects[0]).toHaveAttribute('height', '221');

    // Bar 2 (center)
    expect(rects[1]).toHaveAttribute('x', '52.5');
    expect(rects[1]).toHaveAttribute('y', '90');
    expect(rects[1]).toHaveAttribute('width', '21');
    expect(rects[1]).toHaveAttribute('height', '132');

    // Bar 3 (right)
    expect(rects[2]).toHaveAttribute('x', '105');
    expect(rects[2]).toHaveAttribute('y', '0');
    expect(rects[2]).toHaveAttribute('width', '21');
    expect(rects[2]).toHaveAttribute('height', '312');
  });

  it('renders mark variant with auto, light, and dark modes', () => {
    const { rerender } = render(<BrandLogo variant="mark" mode="dark" data-testid="mark-dark" />);
    expect(screen.getByTestId('mark-dark')).toHaveAttribute('fill', '#ffffff');

    rerender(<BrandLogo variant="mark" mode="light" data-testid="mark-light" />);
    expect(screen.getByTestId('mark-light')).toHaveAttribute('fill', '#000000');

    rerender(<BrandLogo variant="mark" mode="auto" data-testid="mark-auto" />);
    expect(screen.getByTestId('mark-auto')).toHaveAttribute('fill', 'currentColor');
  });

  it('renders tile variant with architectural rounded container', () => {
    const { container } = render(<BrandLogo variant="tile" size="sm" />);
    const tile = container.firstChild as HTMLElement;
    expect(tile).toHaveClass('rounded-lg');
    expect(container.querySelector('svg')).toBeInTheDocument();
  });

  it('renders full lockup variant with wordmark', () => {
    render(<BrandLogo variant="full" />);
    expect(screen.getByText('ChronosAI')).toBeInTheDocument();
  });
});
