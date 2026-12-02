import Lenis from 'lenis';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

if (typeof window !== 'undefined') {
  gsap.registerPlugin(ScrollTrigger);
}

let lenisInstance: Lenis | null = null;
let rafId: number | null = null;

export function isLenisSupported(): boolean {
  if (typeof window === 'undefined') return false;
  const isFinePointer = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  return isFinePointer && !prefersReducedMotion;
}

export function initLenis(): Lenis | null {
  if (!isLenisSupported()) return null;
  if (lenisInstance) return lenisInstance;

  lenisInstance = new Lenis({
    duration: 1.2,
    easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
    smoothWheel: true,
    allowNestedScroll: true,
    prevent: (node) => {
      const el = node instanceof HTMLElement ? node : null;
      if (!el) return false;
      return Boolean(
        el.hasAttribute?.('data-lenis-prevent') ||
        el.hasAttribute?.('data-lenis-prevent-wheel') ||
        el.hasAttribute?.('data-lenis-prevent-horizontal') ||
        (el.closest && el.closest('[data-lenis-prevent], [data-lenis-prevent-wheel], [data-lenis-prevent-horizontal]'))
      );
    },
  });

  lenisInstance.on('scroll', ScrollTrigger.update);

  function raf(time: number) {
    lenisInstance?.raf(time);
    rafId = requestAnimationFrame(raf);
  }

  rafId = requestAnimationFrame(raf);
  return lenisInstance;
}

export function destroyLenis(): void {
  if (rafId !== null) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
  if (lenisInstance) {
    lenisInstance.destroy();
    lenisInstance = null;
  }
  if (typeof document !== 'undefined') {
    document.documentElement.classList.remove('lenis', 'lenis-smooth', 'lenis-scrolling', 'lenis-stopped');
    document.documentElement.style.removeProperty('scroll-behavior');
    document.body.classList.remove('lenis', 'lenis-smooth', 'lenis-scrolling', 'lenis-stopped');
    document.body.style.removeProperty('scroll-behavior');
  }
}
