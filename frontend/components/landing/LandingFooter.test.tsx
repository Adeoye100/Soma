import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import LandingFooter, {
  FOOTER_CTA_POSTER_SRC,
  FOOTER_CTA_VIDEO_SRC,
} from './LandingFooter';

const originalMatchMedia = window.matchMedia;
const originalConnectionDescriptor = Object.getOwnPropertyDescriptor(navigator, 'connection');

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

function mockConnection(connection?: { saveData?: boolean; effectiveType?: string; downlink?: number }) {
  Object.defineProperty(navigator, 'connection', {
    configurable: true,
    value: connection
      ? { ...connection, addEventListener: vi.fn(), removeEventListener: vi.fn() }
      : undefined,
  });
}

describe('LandingFooter', () => {
  afterEach(() => {
    cleanup();
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      configurable: true,
      value: originalMatchMedia,
    });
    if (originalConnectionDescriptor) {
      Object.defineProperty(navigator, 'connection', originalConnectionDescriptor);
    } else {
      delete (navigator as unknown as { connection?: unknown }).connection;
    }
    vi.restoreAllMocks();
  });

  it('renders the optimized footer video backdrop inside the footer CTA section', () => {
    mockMatchMedia(false);
    mockConnection({ saveData: false, effectiveType: '4g', downlink: 10 });

    render(
      <MemoryRouter>
        <LandingFooter onScrollToSection={vi.fn()} />
      </MemoryRouter>
    );

    expect(screen.getByTestId('footer-cta-poster')).toHaveAttribute('src', FOOTER_CTA_POSTER_SRC);
    const video = screen.getByTestId('footer-cta-video');
    const sources = Array.from(video.querySelectorAll('source')).map((s) => s.getAttribute('src'));
    expect(sources).toEqual([FOOTER_CTA_VIDEO_SRC]);
  });

  it('keeps only the lightweight poster fallback when prefers-reduced-motion is enabled', () => {
    mockMatchMedia(true);
    mockConnection({ saveData: false, effectiveType: '4g', downlink: 10 });

    render(
      <MemoryRouter>
        <LandingFooter onScrollToSection={vi.fn()} />
      </MemoryRouter>
    );

    expect(screen.getByTestId('footer-cta-poster')).toHaveAttribute('src', FOOTER_CTA_POSTER_SRC);
    expect(screen.queryByTestId('footer-cta-video')).not.toBeInTheDocument();
  });
});
