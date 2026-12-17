import { useEffect, useRef } from 'react';
import { animate, cubicBezier } from 'animejs';

export const easeSpring = cubicBezier(0.22, 1, 0.36, 1);

/**
 * useAnimeEntrance
 *
 * Observes each matching child individually so tall mobile sections never stay hidden.
 * Starts from an already-visible default (no blank opacity:0 gate on slow/mobile loads)
 * and runs a subtle compositor-only upward settle when scrolling into view.
 */
export function useAnimeEntrance<T extends HTMLElement>(
  childSelector = '[data-anime]',
  options?: {
    translateY?: number;
    duration?: number;
    stagger?: number;
    delay?: number;
    ease?: ReturnType<typeof cubicBezier> | string;
  },
) {
  const ref = useRef<T>(null);

  const {
    translateY = 16,
    duration = 380,
    stagger: staggerMs = 45,
    delay = 0,
    ease = easeSpring,
  } = options ?? {};

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;

    const prefersReduced = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    const targets = Array.from(el.querySelectorAll<HTMLElement>(childSelector));
    if (!targets.length || prefersReduced) return;

    const played = new WeakSet<HTMLElement>();
    const indexMap = new Map<HTMLElement, number>();
    targets.forEach((t, idx) => indexMap.set(t, idx));

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          const node = entry.target as HTMLElement;
          if (!entry.isIntersecting || played.has(node)) return;
          played.add(node);
          observer.unobserve(node);

          const idx = indexMap.get(node) ?? 0;
          animate(node, {
            translateY: [Math.min(translateY, 18), 0],
            duration: Math.min(duration, 420),
            delay: delay + Math.min(idx, 4) * Math.min(staggerMs, 55),
            ease,
          });
        });
      },
      { threshold: 0.05, rootMargin: '0px 0px -20px 0px' },
    );

    targets.forEach((t) => observer.observe(t));
    return () => observer.disconnect();
  }, [childSelector, translateY, duration, staggerMs, delay, ease]);

  return ref;
}

/**
 * animeHeroIn
 *
 * Progressive-enhancement hero entrance: content is already visible at opacity: 1
 * on first paint for immediate LCP, and smoothly settles into place within <= 340ms.
 */
export function animeHeroIn(container: HTMLElement) {
  const prefersReduced = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
  if (prefersReduced) return;

  const words = Array.from(container.querySelectorAll<HTMLElement>('[data-hero-word]'));
  const sub = container.querySelector<HTMLElement>('[data-hero-sub]');
  const ctas = Array.from(container.querySelectorAll<HTMLElement>('[data-hero-cta]'));

  if (words.length) {
    animate(words, {
      translateY: ['18%', '0%'],
      duration: 300,
      delay: (_el, i) => i * 16,
      ease: easeSpring,
    });
  }

  if (sub) {
    animate(sub, {
      translateY: [8, 0],
      duration: 300,
      delay: 80,
      ease: easeSpring,
    });
  }

  if (ctas.length) {
    animate(ctas, {
      translateY: [10, 0],
      duration: 320,
      delay: (_el, i) => 120 + i * 40,
      ease: easeSpring,
    });
  }
}
