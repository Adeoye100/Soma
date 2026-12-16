import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { RotateCcw, X } from 'lucide-react';
import { cn } from '@/lib/utils';

export const UI_EASE_OUT = [0.23, 1, 0.32, 1] as const;
export const TAB_SPRING = { type: 'spring' as const, stiffness: 520, damping: 38, mass: 0.8 };
export const LAYOUT_SPRING = { type: 'spring' as const, stiffness: 420, damping: 34, mass: 0.85 };
export const TOAST_SPRING = { type: 'spring' as const, stiffness: 440, damping: 32 };

function prefersReducedMotionNow(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return true;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function supportsFineHover(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(hover: hover) and (pointer: fine)').matches;
}

/* ============================================================================
 * 1. AnimatedNumber — Zero-re-render, interruptible numeric counter
 *    Writes directly to spanRef.current.textContent inside rAF so React never
 *    re-renders per frame. Interrupts smoothly from the current rendered value.
 * ============================================================================ */

export interface AnimatedNumberProps {
  value: number;
  decimals?: number;
  prefix?: string;
  suffix?: string;
  durationMs?: number;
  className?: string;
  'aria-label'?: string;
}

export const AnimatedNumber: React.FC<AnimatedNumberProps> = ({
  value,
  decimals = 0,
  prefix = '',
  suffix = '',
  durationMs = 420,
  className,
  'aria-label': ariaLabel,
}) => {
  const safeTarget = Number.isFinite(value) ? value : 0;
  const format = (num: number) => `${prefix}${num.toFixed(decimals)}${suffix}`;

  const spanRef = useRef<HTMLSpanElement | null>(null);
  const currentValRef = useRef<number>(safeTarget);
  const mountedRef = useRef<boolean>(false);

  useEffect(() => {
    const el = spanRef.current;
    if (!el) return;

    const isTestEnv = typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent);
    if (prefersReducedMotionNow() || isTestEnv) {
      currentValRef.current = safeTarget;
      el.textContent = format(safeTarget);
      mountedRef.current = true;
      return;
    }

    const from = mountedRef.current ? currentValRef.current : 0;
    mountedRef.current = true;
    const to = safeTarget;

    if (Math.abs(to - from) < 0.001) {
      currentValRef.current = to;
      el.textContent = format(to);
      return;
    }

    let frameId = 0;
    let startTs: number | null = null;

    const tick = (now: number) => {
      if (startTs === null) startTs = now;
      const t = Math.min((now - startTs) / durationMs, 1);
      // Cubic ease-out for crisp deceleration
      const eased = 1 - Math.pow(1 - t, 3);
      const next = from + (to - from) * eased;
      currentValRef.current = next;
      if (spanRef.current) {
        spanRef.current.textContent = format(next);
      }
      if (t < 1) {
        frameId = window.requestAnimationFrame(tick);
      } else {
        currentValRef.current = to;
        if (spanRef.current) {
          spanRef.current.textContent = format(to);
        }
      }
    };

    frameId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(frameId);
    };
  }, [safeTarget, decimals, prefix, suffix, durationMs]);

  return (
    <span
      ref={spanRef}
      className={cn('tabular-nums', className)}
      aria-label={ariaLabel}
    >
      {format(safeTarget)}
    </span>
  );
};

/* ============================================================================
 * 2. SpotlightCard — Zero-re-render warm mouse spotlight card
 *    Updates only an isolated overlay ref (no React state, no inherited CSS
 *    variables on parent) and disables on touch / reduced-motion devices.
 * ============================================================================ */

export interface SpotlightCardProps extends React.HTMLAttributes<HTMLDivElement> {
  spotlightRadius?: number;
  disabled?: boolean;
}

export const SpotlightCard = React.forwardRef<HTMLDivElement, SpotlightCardProps>(
  ({ className, children, spotlightRadius = 280, disabled = false, onPointerMove, onPointerLeave, ...props }, forwardedRef) => {
    const innerRef = useRef<HTMLDivElement | null>(null);
    const spotlightRef = useRef<HTMLDivElement | null>(null);

    const setRefs = (node: HTMLDivElement | null) => {
      innerRef.current = node;
      if (typeof forwardedRef === 'function') {
        forwardedRef(node);
      } else if (forwardedRef) {
        forwardedRef.current = node;
      }
    };

    const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
      onPointerMove?.(e);
      if (disabled || !supportsFineHover() || prefersReducedMotionNow()) return;
      const card = innerRef.current;
      const overlay = spotlightRef.current;
      if (!card || !overlay) return;
      const rect = card.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      overlay.style.background = `radial-gradient(${spotlightRadius}px circle at ${x}px ${y}px, var(--color-cobalt-mute), transparent 72%)`;
      overlay.style.opacity = '1';
    };

    const handlePointerLeave = (e: React.PointerEvent<HTMLDivElement>) => {
      onPointerLeave?.(e);
      const overlay = spotlightRef.current;
      if (overlay) {
        overlay.style.opacity = '0';
      }
    };

    return (
      <div
        ref={setRefs}
        onPointerMove={handlePointerMove}
        onPointerLeave={handlePointerLeave}
        className={cn('relative overflow-hidden', className)}
        {...props}
      >
        <div
          ref={spotlightRef}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-0 opacity-0 transition-opacity duration-200 ease-ui"
        />
        <div className="relative z-[1] h-full flex flex-col">{children}</div>
      </div>
    );
  }
);
SpotlightCard.displayName = 'SpotlightCard';

/* ============================================================================
 * 3. SlidingTabIndicator — Interruptible shared-layout active tab highlight
 * ============================================================================ */

export interface SlidingTabIndicatorProps {
  layoutId: string;
  className?: string;
}

export const SlidingTabIndicator: React.FC<SlidingTabIndicatorProps> = ({
  layoutId,
  className,
}) => {
  const reduced = useReducedMotion();
  return (
    <motion.span
      layoutId={layoutId}
      aria-hidden="true"
      transition={reduced ? { duration: 0 } : TAB_SPRING}
      className={cn('pointer-events-none absolute inset-0 z-0 bg-primary', className)}
    />
  );
};

/* ============================================================================
 * 4. DirectionalSlide — Direction-aware, interruptible slide transition
 *    Forward (+1) slides in from right; Backward (-1) slides in from left.
 *    Uses composite-only transform + opacity.
 * ============================================================================ */

export interface DirectionalSlideProps {
  slideKey: string | number;
  direction: 1 | -1;
  distance?: number;
  className?: string;
  children: React.ReactNode;
}

export const DirectionalSlide: React.FC<DirectionalSlideProps> = ({
  slideKey,
  direction,
  distance = 24,
  className,
  children,
}) => {
  const reduced = useReducedMotion();

  return (
    <AnimatePresence mode="popLayout" initial={false} custom={direction}>
      <motion.div
        key={slideKey}
        custom={direction}
        initial={
          reduced
            ? { opacity: 0 }
            : { opacity: 0, transform: `translateX(${direction * distance}px)` }
        }
        animate={
          reduced
            ? { opacity: 1 }
            : { opacity: 1, transform: 'translateX(0px)' }
        }
        exit={
          reduced
            ? { opacity: 0 }
            : { opacity: 0, transform: `translateX(${-direction * distance}px)` }
        }
        transition={reduced ? { duration: 0.1 } : { duration: 0.22, ease: UI_EASE_OUT }}
        className={className}
      >
        {children}
      </motion.div>
    </AnimatePresence>
  );
};

/* ============================================================================
 * 5. UndoToast — Interruptible animated undo bar with composite scaleX timer
 * ============================================================================ */

export interface UndoToastItem {
  id: string;
  message: string;
  actionLabel?: string;
  durationMs?: number;
  onUndo: () => void;
}

export interface UndoToastProps {
  item: UndoToastItem | null;
  onDismiss: () => void;
}

export const UndoToast: React.FC<UndoToastProps> = ({ item, onDismiss }) => {
  const reduced = useReducedMotion();
  const [paused, setPaused] = useState(false);
  const remainingRef = useRef<number>(item?.durationMs ?? 5000);
  const startedAtRef = useRef<number>(Date.now());
  const timerRef = useRef<number | null>(null);

  const durationMs = item?.durationMs ?? 5000;

  useEffect(() => {
    if (!item) return;
    remainingRef.current = durationMs;
    setPaused(false);
  }, [item?.id, durationMs]);

  useEffect(() => {
    if (!item || paused) return;
    startedAtRef.current = Date.now();
    timerRef.current = window.setTimeout(() => {
      onDismiss();
    }, remainingRef.current);

    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      const elapsed = Date.now() - startedAtRef.current;
      remainingRef.current = Math.max(0, remainingRef.current - elapsed);
    };
  }, [item, paused, onDismiss]);

  const handleUndo = () => {
    if (!item) return;
    item.onUndo();
    onDismiss();
  };

  return (
    <div
      className="pointer-events-none fixed bottom-5 right-5 z-50 flex max-w-sm flex-col items-end"
      aria-live="polite"
      aria-atomic="true"
    >
      <AnimatePresence mode="wait">
        {item && (
          <motion.div
            key={item.id}
            role="status"
            data-testid="undo-toast"
            onMouseEnter={() => setPaused(true)}
            onMouseLeave={() => setPaused(false)}
            onFocus={() => setPaused(true)}
            onBlur={() => setPaused(false)}
            initial={
              reduced
                ? { opacity: 0 }
                : { opacity: 0, transform: 'translateY(16px) scale(0.96)' }
            }
            animate={
              reduced
                ? { opacity: 1 }
                : { opacity: 1, transform: 'translateY(0px) scale(1)' }
            }
            exit={
              reduced
                ? { opacity: 0 }
                : { opacity: 0, transform: 'translateY(16px) scale(0.96)' }
            }
            transition={reduced ? { duration: 0.12 } : TOAST_SPRING}
            className="pointer-events-auto relative w-full overflow-hidden border border-border bg-surface-1 text-text-1"
          >
            <div className="flex items-center justify-between gap-3 px-4 py-3">
              <p className="text-xs sm:text-sm text-text-1 leading-snug">{item.message}</p>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={handleUndo}
                  className="inline-flex h-7 items-center gap-1 rounded-none border border-primary bg-primary px-2.5 text-xs font-semibold text-primary-foreground transition-[opacity,transform] duration-150 ease-ui hover:opacity-90 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <RotateCcw className="size-3" aria-hidden="true" />
                  <span>{item.actionLabel || 'Undo'}</span>
                </button>
                <button
                  type="button"
                  onClick={onDismiss}
                  aria-label="Dismiss notification"
                  className="inline-flex size-7 items-center justify-center rounded-none border border-transparent text-text-3 hover:border-border hover:bg-surface-2 hover:text-text-1 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <X className="size-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>

            {/* Composite-only scaleX countdown bar */}
            {!reduced && (
              <motion.div
                key={`${item.id}-${paused ? 'paused' : 'running'}`}
                aria-hidden="true"
                initial={{ scaleX: Math.max(0, Math.min(1, remainingRef.current / durationMs)) }}
                animate={{ scaleX: paused ? Math.max(0, Math.min(1, remainingRef.current / durationMs)) : 0 }}
                transition={
                  paused
                    ? { duration: 0 }
                    : { duration: remainingRef.current / 1000, ease: 'linear' }
                }
                className="h-0.5 w-full origin-left bg-primary"
              />
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
