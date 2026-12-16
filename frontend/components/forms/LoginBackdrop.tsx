import React, { useEffect, useRef, useState } from 'react';

export interface LoginBackdropAsset {
  id: string;
  webp: string;
  fallback: string;
}

export const LOGIN_BACKDROP_IMAGES: readonly LoginBackdropAsset[] = [
  { id: '01', webp: '/login-bg-01.webp', fallback: '/login-bg-01.webp' },
  { id: '02', webp: '/login-bg-02.webp', fallback: '/login-bg-02.webp' },
  { id: '03', webp: '/login-bg-03.webp', fallback: '/login-bg-03.webp' },
  { id: '04', webp: '/login-bg-04.webp', fallback: '/login-bg-04.webp' },
  { id: '05', webp: '/login-bg-05.webp', fallback: '/login-bg-05.webp' },
] as const;

export const LOGIN_BACKDROP_STORAGE_KEY = 'somma_login_backdrop_index';
export const LOGIN_BACKDROP_MORPH_INTERVAL_MS = 8500;

/**
 * Selects a fresh background index on every page refresh so consecutive visits
 * never show the same image twice in a row. Cycles deterministically across
 * 01..05 once initialized, starting from a random slot on the first visit.
 */
export function pickNextRefreshBackdropIndex(
  storage: Storage | null | undefined = typeof window !== 'undefined' ? window.sessionStorage : undefined,
  randomFn: () => number = Math.random
): number {
  const count = LOGIN_BACKDROP_IMAGES.length;
  let nextIndex = Math.floor(randomFn() * count) % count;

  try {
    if (storage) {
      const raw = storage.getItem(LOGIN_BACKDROP_STORAGE_KEY);
      if (raw !== null) {
        const parsed = Number.parseInt(raw, 10);
        if (Number.isInteger(parsed) && parsed >= 0 && parsed < count) {
          nextIndex = (parsed + 1) % count;
        }
      }
      storage.setItem(LOGIN_BACKDROP_STORAGE_KEY, String(nextIndex));
    }
  } catch {
    // Storage can be restricted in private browsing contexts; keep random fallback.
  }

  return nextIndex;
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Full-bleed login background cycling through optimized login-bg-01..05.webp
 * frames. Picks a new image on every page refresh and softly morphs between
 * frames with composite-only opacity and scale transforms.
 */
export const LoginBackdrop: React.FC = () => {
  const [activeIndex, setActiveIndex] = useState<number>(() => pickNextRefreshBackdropIndex());
  const [previousIndex, setPreviousIndex] = useState<number | null>(null);
  const [isMorphingIn, setIsMorphingIn] = useState<boolean>(false);
  const [reducedMotion, setReducedMotion] = useState<boolean>(() => prefersReducedMotion());
  const activeIndexRef = useRef<number>(activeIndex);

  useEffect(() => {
    activeIndexRef.current = activeIndex;
  }, [activeIndex]);

  useEffect(() => {
    const mediaQuery = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!mediaQuery) return;
    const onChange = () => setReducedMotion(mediaQuery.matches);
    onChange();
    mediaQuery.addEventListener?.('change', onChange);
    return () => mediaQuery.removeEventListener?.('change', onChange);
  }, []);

  // Preload the next image silently so morph crossfades never flicker
  useEffect(() => {
    const nextAsset = LOGIN_BACKDROP_IMAGES[(activeIndex + 1) % LOGIN_BACKDROP_IMAGES.length];
    if (!nextAsset || typeof Image === 'undefined') return;
    const preloader = new Image();
    preloader.decoding = 'async';
    preloader.src = nextAsset.webp;
  }, [activeIndex]);

  // Morph smoothly to the next image while the user remains on the login page
  useEffect(() => {
    if (reducedMotion) return;

    let frameId: number | null = null;
    const intervalId = window.setInterval(() => {
      const current = activeIndexRef.current;
      const next = (current + 1) % LOGIN_BACKDROP_IMAGES.length;

      setPreviousIndex(current);
      setActiveIndex(next);
      setIsMorphingIn(true);

      try {
        window.sessionStorage?.setItem(LOGIN_BACKDROP_STORAGE_KEY, String(next));
      } catch {
        // Ignore restricted storage
      }

      frameId = window.requestAnimationFrame(() => {
        setIsMorphingIn(false);
      });
    }, LOGIN_BACKDROP_MORPH_INTERVAL_MS);

    return () => {
      window.clearInterval(intervalId);
      if (frameId !== null) window.cancelAnimationFrame(frameId);
    };
  }, [reducedMotion]);

  const activeAsset = LOGIN_BACKDROP_IMAGES[activeIndex];
  const previousAsset = previousIndex !== null ? LOGIN_BACKDROP_IMAGES[previousIndex] : null;

  return (
    <div
      className="fixed inset-0 z-0 pointer-events-none overflow-hidden bg-[#1e1e1c]"
      aria-hidden="true"
      data-testid="login-backdrop"
      data-active-index={activeIndex}
    >
      {/* Outgoing frame stays mounted underneath during morph crossfade */}
      {previousAsset && previousAsset.id !== activeAsset.id && (
        <picture>
          <source srcSet={previousAsset.webp} type="image/webp" />
          <img
            key={`prev-${previousAsset.id}`}
            src={previousAsset.fallback}
            alt=""
            decoding="async"
            data-testid="login-backdrop-prev"
            className="absolute inset-0 w-full h-full object-cover opacity-100 scale-100"
          />
        </picture>
      )}

      {/* Active frame morphs in using composite-only opacity and scale */}
      <picture>
        <source srcSet={activeAsset.webp} type="image/webp" />
        <img
          key={`active-${activeAsset.id}`}
          src={activeAsset.fallback}
          alt=""
          decoding="async"
          data-testid="login-backdrop-active"
          className={`absolute inset-0 w-full h-full object-cover transition-[opacity,transform] ${
            isMorphingIn ? 'opacity-0 scale-105' : 'opacity-100 scale-100'
          }`}
          style={{
            transitionDuration: '1200ms',
            transitionTimingFunction: 'cubic-bezier(0.32, 0.72, 0, 1)',
          }}
        />
      </picture>

      {/* Flat contrast scrim (no CSS background gradient) */}
      <div className="absolute inset-0 bg-[#1e1e1c]/65" />
    </div>
  );
};

export default LoginBackdrop;
