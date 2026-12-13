import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import LoginBackdrop, {
  LOGIN_BACKDROP_IMAGES,
  LOGIN_BACKDROP_MORPH_INTERVAL_MS,
  LOGIN_BACKDROP_STORAGE_KEY,
  pickNextRefreshBackdropIndex,
} from './LoginBackdrop';

const originalMatchMedia = window.matchMedia;

function mockMatchMedia(reducedMotion: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: query === '(prefers-reduced-motion: reduce)' ? reducedMotion : false,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  });
}

describe('LoginBackdrop', () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    window.sessionStorage.clear();
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      configurable: true,
      value: originalMatchMedia,
    });
    vi.restoreAllMocks();
  });

  it('cycles through a new image from 01.png to 05.png on every page refresh', () => {
    const seenIndices: number[] = [];
    const first = pickNextRefreshBackdropIndex(window.sessionStorage, () => 0);
    seenIndices.push(first);

    for (let i = 1; i < LOGIN_BACKDROP_IMAGES.length; i += 1) {
      const next = pickNextRefreshBackdropIndex(window.sessionStorage, () => 0);
      expect(next).not.toBe(seenIndices[seenIndices.length - 1]);
      seenIndices.push(next);
    }

    expect(seenIndices).toEqual([0, 1, 2, 3, 4]);
    expect(window.sessionStorage.getItem(LOGIN_BACKDROP_STORAGE_KEY)).toBe('4');
  });

  it('morphs smoothly to the next background while mounted on normal motion settings', () => {
    vi.useFakeTimers();
    mockMatchMedia(false);
    window.sessionStorage.setItem(LOGIN_BACKDROP_STORAGE_KEY, '0');

    render(<LoginBackdrop />);

    const backdrop = screen.getByTestId('login-backdrop');
    expect(backdrop).toHaveAttribute('data-active-index', '1');
    expect(screen.getByTestId('login-backdrop-active')).toHaveAttribute('src', '/login-bg-02.webp');

    act(() => {
      vi.advanceTimersByTime(LOGIN_BACKDROP_MORPH_INTERVAL_MS);
    });

    expect(backdrop).toHaveAttribute('data-active-index', '2');
    expect(screen.getByTestId('login-backdrop-active')).toHaveAttribute('src', '/login-bg-03.webp');
    expect(screen.getByTestId('login-backdrop-prev')).toHaveAttribute('src', '/login-bg-02.webp');
  });

  it('keeps refresh rotation but disables automatic morph timer under prefers-reduced-motion', () => {
    vi.useFakeTimers();
    mockMatchMedia(true);
    window.sessionStorage.setItem(LOGIN_BACKDROP_STORAGE_KEY, '2');

    render(<LoginBackdrop />);

    const backdrop = screen.getByTestId('login-backdrop');
    expect(backdrop).toHaveAttribute('data-active-index', '3');

    act(() => {
      vi.advanceTimersByTime(LOGIN_BACKDROP_MORPH_INTERVAL_MS * 2);
    });

    expect(backdrop).toHaveAttribute('data-active-index', '3');
    expect(screen.queryByTestId('login-backdrop-prev')).not.toBeInTheDocument();
  });
});
