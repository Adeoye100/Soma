import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import LandingPage from './LandingPage';

vi.mock('gsap', () => ({
  default: {
    registerPlugin: vi.fn(),
    context: (fn: () => void) => {
      fn();
      return { revert: vi.fn() };
    },
    set: vi.fn(),
    to: vi.fn(),
  },
}));

vi.mock('gsap/ScrollTrigger', () => ({
  ScrollTrigger: {},
}));

vi.mock('./ThemeToggle', () => ({
  default: () => <button type="button">Toggle theme</button>,
}));

describe('LandingPage', () => {
  afterEach(() => {
    cleanup();
  });

  it('renders brand, immediate-LCP headline, honest CTAs, pause motion control, and key section headings', () => {
    render(
      <MemoryRouter>
        <LandingPage />
      </MemoryRouter>
    );

    // Brand name appears in nav and footer
    expect(screen.getAllByText('Somma').length).toBeGreaterThan(0);

    // Hero headline words render immediately visible (no opacity: 0 LCP gate)
    const firstWord = screen.getByText('Turn');
    expect(firstWord).toBeInTheDocument();
    expect(firstWord.style.opacity).not.toBe('0');
    expect(screen.getByText('know.')).toBeInTheDocument();

    // Honest primary CTA and visible cost/privacy reassurance
    expect(screen.getAllByRole('button', { name: /^Start free$/i }).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Free to start/i).length).toBeGreaterThan(0);

    // Pause/play control for background motion (WCAG 2.2.2)
    expect(
      screen.getByRole('button', { name: /(Pause|Play) background animation/i })
    ).toBeInTheDocument();

    // Semantic anchor links in header navigation
    expect(screen.getAllByRole('link', { name: /Study workflows/i }).length).toBeGreaterThan(0);

    // Workflow section heading aligned with the 4 actual steps
    expect(
      screen.getByText(/From lecture notes to a graded practice exam in four steps/i)
    ).toBeInTheDocument();

    // Features section heading
    expect(
      screen.getByText(/Built for how exams actually work/i)
    ).toBeInTheDocument();

    // FAQ section heading + free tier & proctoring transparency
    expect(
      screen.getByText(/Common questions before you start/i)
    ).toBeInTheDocument();
    expect(screen.getByText(/Is Somma free to use\?/i)).toBeInTheDocument();

    // Footer CTA heading
    expect(
      screen.getByText(/Ready to test yourself on your own notes/i)
    ).toBeInTheDocument();

    // Clicking "Try a sample exam" ensures Live session tab is active
    fireEvent.click(screen.getByRole('button', { name: /Try a sample exam/i }));
    const liveTab = screen.getAllByRole('tab', { name: /Live session/i })[0];
    expect(liveTab).toHaveAttribute('aria-selected', 'true');
  });
});
