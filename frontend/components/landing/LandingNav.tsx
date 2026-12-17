import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { Show, UserButton } from '@clerk/react';
import ThemeToggle from '../ThemeToggle';
import AppIcon from '../AppIcon';
import { useMagneticHover } from '../../utils/animeMotion';

const NAV_ITEMS = [
  { label: 'How it works', id: 'how-it-works' },
  { label: 'Features', id: 'features' },
  { label: 'Study workflows', id: 'study-workflows' },
  { label: 'FAQ', id: 'faq' },
];

export const LandingNav: React.FC = () => {
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [activeSection, setActiveSection] = useState<string>('');
  const ctaBtnRef = useMagneticHover<HTMLButtonElement>({ strength: 5 });
  const hamburgerRef = useRef<HTMLButtonElement | null>(null);
  const drawerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 20);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // Scrollspy for active navigation section
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return;
    const sections = NAV_ITEMS.map((item) => document.getElementById(item.id)).filter(
      (el): el is HTMLElement => Boolean(el)
    );
    if (!sections.length) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio);
        if (visible[0]?.target?.id) {
          setActiveSection(visible[0].target.id);
        }
      },
      { rootMargin: '-25% 0px -55% 0px', threshold: [0, 0.25, 0.5] }
    );

    sections.forEach((sec) => observer.observe(sec));
    return () => observer.disconnect();
  }, []);

  // Close mobile drawer when crossing the md (768px) breakpoint where hamburger hides
  useEffect(() => {
    const onResize = () => {
      if (window.innerWidth >= 768) setMobileOpen(false);
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Body scroll lock, Escape dismissal, focus placement & focus trap for mobile drawer
  useEffect(() => {
    if (!mobileOpen) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const focusTimer = window.setTimeout(() => {
      const firstLink = drawerRef.current?.querySelector<HTMLElement>('a, button');
      firstLink?.focus();
    }, 30);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setMobileOpen(false);
        hamburgerRef.current?.focus();
        return;
      }

      if (e.key === 'Tab' && drawerRef.current) {
        const focusables = Array.from(
          drawerRef.current.querySelectorAll<HTMLElement>(
            'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        );
        if (hamburgerRef.current) {
          focusables.unshift(hamburgerRef.current);
        }
        if (focusables.length === 0) return;

        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [mobileOpen]);

  const handleStartFree = () => {
    setMobileOpen(false);
    navigate('/login', { state: { showSignup: true } });
  };

  const handleSignIn = () => {
    setMobileOpen(false);
    navigate('/login');
  };

  return (
    <>
      <header
        className={`fixed top-0 left-0 right-0 z-50 transition-colors duration-200 ${
          scrolled
            ? 'bg-base/95 backdrop-blur-md border-b border-border'
            : 'bg-base/40 backdrop-blur-sm border-b border-transparent'
        }`}
      >
        <nav
          className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4"
          aria-label="Main navigation"
        >
          {/* Brand */}
          <a
            href="#main-content"
            onClick={(e) => {
              e.preventDefault();
              const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
              window.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' });
            }}
            className="flex items-center gap-2.5 font-['Preospe'] font-bold text-xl text-text-1 tracking-tight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring px-1 shrink-0"
            style={{ fontFamily: "'Preospe', sans-serif" }}
          >
            <AppIcon className="size-7 rounded-full shrink-0" />
            <span>Somma</span>
          </a>

          {/* Desktop nav — semantic anchor links with scrollspy indicator */}
          <div className="hidden md:flex items-center gap-1">
            {NAV_ITEMS.map((item) => {
              const isCurrent = activeSection === item.id;
              return (
                <a
                  key={item.id}
                  href={`#${item.id}`}
                  aria-current={isCurrent ? 'true' : undefined}
                  className={`px-3 py-1.5 text-sm border-b-2 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    isCurrent
                      ? 'text-text-1 font-semibold border-primary'
                      : 'text-text-2 border-transparent hover:text-text-1 hover:border-border'
                  }`}
                >
                  {item.label}
                </a>
              );
            })}
          </div>

          {/* Right cluster */}
          <div className="flex items-center gap-2">
            <ThemeToggle directToggle />
            <Show when="signed-in">
              <button
                type="button"
                onClick={() => navigate('/dashboard')}
                className="inline-flex items-center px-3 py-1.5 sm:px-3.5 rounded-none border border-primary bg-primary text-primary-foreground text-xs sm:text-sm font-semibold transition-all duration-150 hover:opacity-90 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Dashboard
              </button>
              <UserButton />
            </Show>
            <Show when="signed-out">
              <button
                type="button"
                onClick={handleSignIn}
                className="hidden sm:inline-flex items-center px-3 py-2 text-sm font-medium text-text-2 hover:text-text-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Sign in
              </button>
              <button
                ref={ctaBtnRef}
                type="button"
                onClick={handleStartFree}
                className="inline-flex items-center px-3 py-1.5 sm:px-4 sm:py-2 rounded-none border border-primary bg-primary text-primary-foreground text-xs sm:text-sm font-semibold transition-all duration-150 hover:opacity-90 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-base"
              >
                Start free
              </button>
            </Show>

            {/* Hamburger — 44x44px touch target */}
            <button
              ref={hamburgerRef}
              type="button"
              onClick={() => setMobileOpen((v) => !v)}
              className="md:hidden flex items-center justify-center size-11 rounded-none border border-border bg-surface-1 text-text-2 hover:text-text-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              aria-label={mobileOpen ? 'Close menu' : 'Open menu'}
              aria-expanded={mobileOpen}
              aria-controls="mobile-nav-drawer"
            >
              <div className="relative size-4">
                <span
                  className={`absolute left-0 block h-0.5 w-4 bg-current transition-all duration-200 ease-snap ${
                    mobileOpen ? 'top-2 rotate-45' : 'top-1'
                  }`}
                />
                <span
                  className={`absolute left-0 block h-0.5 w-4 bg-current transition-all duration-150 ${
                    mobileOpen ? 'opacity-0 scale-x-0' : 'top-2 opacity-100'
                  }`}
                />
                <span
                  className={`absolute left-0 block h-0.5 w-4 bg-current transition-all duration-200 ease-snap ${
                    mobileOpen ? 'top-2 -rotate-45' : 'top-3'
                  }`}
                />
              </div>
            </button>
          </div>
        </nav>
      </header>

      {/* Mobile overlay */}
      <AnimatePresence>
        {mobileOpen && (
          <motion.div
            id="mobile-nav-drawer"
            ref={drawerRef}
            role="dialog"
            aria-modal="true"
            aria-label="Mobile navigation menu"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="fixed inset-0 z-40 bg-base/95 backdrop-blur-xl flex flex-col pt-20 px-6 md:hidden overflow-y-auto"
          >
            <nav className="flex flex-col gap-1" aria-label="Mobile navigation">
              {NAV_ITEMS.map((item, i) => (
                <motion.a
                  key={item.id}
                  href={`#${item.id}`}
                  initial={{ opacity: 0, y: 18 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{
                    duration: 0.28,
                    delay: i * 0.04,
                    ease: [0.22, 1, 0.36, 1],
                  }}
                  onClick={() => setMobileOpen(false)}
                  className="text-left text-2xl font-heading font-bold text-text-1 py-3.5 border-b border-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {item.label}
                </motion.a>
              ))}
              <motion.div
                initial={{ opacity: 0, y: 18 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{
                  duration: 0.28,
                  delay: NAV_ITEMS.length * 0.04,
                  ease: [0.22, 1, 0.36, 1],
                }}
                className="pt-6 flex flex-col gap-3"
              >
                <Show when="signed-in">
                  <button
                    type="button"
                    onClick={() => {
                      setMobileOpen(false);
                      navigate('/dashboard');
                    }}
                    className="w-full py-3.5 rounded-none border border-primary bg-primary text-primary-foreground font-semibold text-base active:scale-[0.98] transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-base"
                  >
                    Go to Dashboard
                  </button>
                  <div className="flex items-center justify-between px-2 py-2 border-t border-border">
                    <span className="text-sm text-text-2">Account</span>
                    <UserButton />
                  </div>
                </Show>
                <Show when="signed-out">
                  <button
                    type="button"
                    onClick={handleStartFree}
                    className="w-full py-3.5 rounded-none border border-primary bg-primary text-primary-foreground font-semibold text-base active:scale-[0.98] transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-base"
                  >
                    Start free
                  </button>
                  <button
                    type="button"
                    onClick={handleSignIn}
                    className="w-full py-3.5 rounded-none border border-border bg-surface-1 text-text-1 font-semibold text-base hover:bg-surface-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    Sign in
                  </button>
                </Show>
              </motion.div>
            </nav>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
};

export default LandingNav;
