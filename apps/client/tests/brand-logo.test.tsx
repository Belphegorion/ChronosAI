import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { BrandLogo, BrandMark } from '../src/components/BrandLogo';

describe('BrandLogo & BrandMark Component Suite', () => {
  it('renders BrandMark with the geometric A² architectural emblem', () => {
    const { container } = render(<BrandMark data-testid="brand-mark" />);
    const svg = screen.getByTestId('brand-mark');
    expect(svg).toBeInTheDocument();
    expect(svg).toHaveAttribute('viewBox', '0 0 64 64');
    expect(svg).toHaveAttribute('fill-rule', 'evenodd');

    const paths = container.querySelectorAll('path');
    expect(paths).toHaveLength(3);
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

  it('renders full lockup variant with Asquare wordmark', () => {
    render(<BrandLogo variant="full" />);
    expect(screen.getByText('Asquare')).toBeInTheDocument();
  });
});
