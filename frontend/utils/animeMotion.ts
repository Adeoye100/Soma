import { useEffect, useRef } from 'react';
import { animate, cubicBezier, stagger } from 'animejs';

// Custom cubic-bezier easings for high-precision tactile motion
export const easePower4Out = cubicBezier(0.16, 1, 0.3, 1);
export const easeSpringOvershoot = cubicBezier(0.34, 1.56, 0.64, 1);
export const easeDecel = cubicBezier(0.22, 1, 0.36, 1);

function supportsFineHoverPointer(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return (
    !window.matchMedia('(prefers-reduced-motion: reduce)').matches &&
    window.matchMedia('(hover: hover) and (pointer: fine)').matches
  );
}

/**
 * useMagneticHover
 * Gives CTA buttons or interactive elements a subtle, interruptible magnetic pull
 * (±6px cursor tracking) with spring recoil on release. Gated to fine-pointer hover
 * devices and respects prefers-reduced-motion.
 */
export function useMagneticHover<T extends HTMLElement>(options?: {
  strength?: number;
  disabled?: boolean;
}) {
  const ref = useRef<T>(null);
  const { strength = 6, disabled = false } = options ?? {};

  useEffect(() => {
    const el = ref.current;
    if (!el || disabled || !supportsFineHoverPointer()) return;

    let activeAnim: { pause?: () => void } | null = null;
    let pressed = false;

    const retarget = (x: number, y: number, duration: number, ease: any) => {
      activeAnim?.pause?.();
      activeAnim = animate(el, {
        translateX: x,
        translateY: y,
        duration,
        ease,
      });
    };

    const handlePointerMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || pressed) return;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;

      const deltaX = (e.clientX - (rect.left + rect.width / 2)) / (rect.width / 2);
      const deltaY = (e.clientY - (rect.top + rect.height / 2)) / (rect.height / 2);

      const pullX = Math.max(-strength, Math.min(strength, deltaX * strength));
      const pullY = Math.max(-strength, Math.min(strength, deltaY * strength));

      retarget(pullX, pullY, 130, easeDecel);
    };

    const handlePointerDown = () => {
      pressed = true;
      retarget(0, 0, 100, easeDecel);
    };

    const handlePointerUp = () => {
      pressed = false;
    };

    const handlePointerLeave = () => {
      pressed = false;
      retarget(0, 0, 420, easeSpringOvershoot);
    };

    el.addEventListener('pointermove', handlePointerMove);
    el.addEventListener('pointerdown', handlePointerDown);
    el.addEventListener('pointerup', handlePointerUp);
    el.addEventListener('pointerleave', handlePointerLeave);

    return () => {
      activeAnim?.pause?.();
      el.removeEventListener('pointermove', handlePointerMove);
      el.removeEventListener('pointerdown', handlePointerDown);
      el.removeEventListener('pointerup', handlePointerUp);
      el.removeEventListener('pointerleave', handlePointerLeave);
    };
  }, [strength, disabled]);

  return ref;
}

/**
 * useTactile3DTilt
 * Gives cards a subtle, interruptible 3D tilt with spring recoil on pointer leave.
 * Gated to fine-pointer hover devices and respects prefers-reduced-motion.
 */
export function useTactile3DTilt<T extends HTMLElement>(options?: {
  maxTilt?: number;
  scale?: number;
  disabled?: boolean;
}) {
  const ref = useRef<T>(null);
  const { maxTilt = 4, scale = 1.012, disabled = false } = options ?? {};

  useEffect(() => {
    const el = ref.current;
    if (!el || disabled || !supportsFineHoverPointer()) return;

    let activeAnim: { pause?: () => void } | null = null;
    el.style.transformStyle = 'preserve-3d';

    const handlePointerMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;

      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;

      const normX = (x / rect.width - 0.5) * 2;
      const normY = (y / rect.height - 0.5) * 2;

      const rotY = normX * maxTilt;
      const rotX = -normY * maxTilt;

      activeAnim?.pause?.();
      activeAnim = animate(el, {
        rotateX: rotX,
        rotateY: rotY,
        scale,
        duration: 150,
        ease: easeDecel,
      });
    };

    const handlePointerLeave = () => {
      activeAnim?.pause?.();
      activeAnim = animate(el, {
        rotateX: 0,
        rotateY: 0,
        scale: 1,
        duration: 460,
        ease: easeSpringOvershoot,
      });
    };

    el.addEventListener('pointermove', handlePointerMove);
    el.addEventListener('pointerleave', handlePointerLeave);

    return () => {
      activeAnim?.pause?.();
      el.removeEventListener('pointermove', handlePointerMove);
      el.removeEventListener('pointerleave', handlePointerLeave);
    };
  }, [maxTilt, scale, disabled]);

  return ref;
}

/**
 * useTactilePress
 * Snappy, interruptible tactile press compression and recoil on pointer up.
 */
export function useTactilePress<T extends HTMLElement>() {
  const ref = useRef<T>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const prefersReduced =
      typeof window === 'undefined' ||
      typeof window.matchMedia !== 'function' ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    let activeAnim: { pause?: () => void } | null = null;

    const handleDown = () => {
      activeAnim?.pause?.();
      activeAnim = animate(el, {
        scale: 0.97,
        duration: 100,
        ease: easeDecel,
      });
    };

    const handleUp = () => {
      activeAnim?.pause?.();
      activeAnim = animate(el, {
        scale: 1,
        duration: 240,
        ease: easeSpringOvershoot,
      });
    };

    el.addEventListener('pointerdown', handleDown);
    el.addEventListener('pointerup', handleUp);
    el.addEventListener('pointercancel', handleUp);
    el.addEventListener('pointerleave', handleUp);

    return () => {
      activeAnim?.pause?.();
      el.removeEventListener('pointerdown', handleDown);
      el.removeEventListener('pointerup', handleUp);
      el.removeEventListener('pointercancel', handleUp);
      el.removeEventListener('pointerleave', handleUp);
    };
  }, []);

  return ref;
}

/**
 * useSvgLineDraw
 * Uses Anime.js to draw SVG stroke paths dynamically on intersection.
 */
export function useSvgLineDraw<T extends SVGSVGElement>(options?: {
  duration?: number;
  delay?: number;
}) {
  const ref = useRef<T>(null);
  const played = useRef(false);
  const { duration = 1200, delay = 100 } = options ?? {};

  useEffect(() => {
    const svg = ref.current;
    if (!svg) return;

    const paths = Array.from(svg.querySelectorAll<SVGGeometryElement>('path, line, circle, rect, polyline'));
    if (!paths.length) return;

    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    paths.forEach((p) => {
      if ('getTotalLength' in p) {
        const len = (p as SVGPathElement).getTotalLength();
        p.style.strokeDasharray = `${len}`;
        p.style.strokeDashoffset = `${len}`;
      }
    });

    const observer = new IntersectionObserver((entries) => {
      if (played.current) return;
      const entry = entries[0];
      if (!entry.isIntersecting) return;
      played.current = true;
      observer.disconnect();

      paths.forEach((p, idx) => {
        animate(p, {
          strokeDashoffset: [null, 0],
          duration,
          delay: delay + idx * 80,
          ease: easePower4Out,
        });
      });
    }, { threshold: 0.1 });

    observer.observe(svg);
    return () => observer.disconnect();
  }, [duration, delay]);

  return ref;
}

/**
 * animeSpringStagger
 * Runs an Anime.js stagger reveal on target elements with spring deceleration.
 */
export function animeSpringStagger(
  targets: HTMLElement[] | string,
  options?: {
    translateY?: number;
    staggerMs?: number;
    duration?: number;
    delay?: number;
  }
) {
  const {
    translateY = 24,
    staggerMs = 35,
    duration = 650,
    delay = 0,
  } = options ?? {};

  const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (prefersReduced) return;

  animate(targets, {
    opacity: [0, 1],
    translateY: [translateY, 0],
    duration,
    delay: stagger(staggerMs, { start: delay }),
    ease: easePower4Out,
  });
}
