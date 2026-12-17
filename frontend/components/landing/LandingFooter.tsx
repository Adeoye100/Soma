import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { X } from 'lucide-react';
import { useAnimeEntrance } from './useAnimeEntrance';
import { useMagneticHover } from '../../utils/animeMotion';
import { shouldUseStaticFallback } from './VideoBackground';
import AppIcon from '../AppIcon';

export const FOOTER_CTA_VIDEO_SRC = '/login-bg-footer.mp4';
export const FOOTER_CTA_POSTER_SRC = '/login-bg-footer-poster.webp';

interface LandingFooterProps {
  onScrollToSection?: (id: string) => void;
}

export const LandingFooter: React.FC<LandingFooterProps> = () => {
  const navigate = useNavigate();
  const [legalModal, setLegalModal] = useState<'privacy' | 'terms' | null>(null);
  const [useStaticOnly, setUseStaticOnly] = useState<boolean>(() => shouldUseStaticFallback());
  const [videoReady, setVideoReady] = useState<boolean>(false);
  const startBtnRef = useMagneticHover<HTMLButtonElement>({ strength: 6 });
  const sectionRef = useRef<HTMLElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const modalRef = useRef<HTMLDivElement | null>(null);
  const modalCloseRef = useRef<HTMLButtonElement | null>(null);
  const lastTriggerRef = useRef<HTMLButtonElement | null>(null);

  const ctaRef = useAnimeEntrance<HTMLDivElement>('[data-anime]', {
    translateY: 16,
    duration: 380,
    stagger: 45,
  });

  useEffect(() => {
    const syncPreference = () => {
      const staticOnly = shouldUseStaticFallback();
      setUseStaticOnly(staticOnly);
      if (staticOnly) {
        setVideoReady(false);
        videoRef.current?.pause();
      }
    };

    syncPreference();
    const mediaQuery = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    mediaQuery?.addEventListener?.('change', syncPreference);
    return () => {
      mediaQuery?.removeEventListener?.('change', syncPreference);
    };
  }, []);

  useEffect(() => {
    if (useStaticOnly) return;
    const target = sectionRef.current;
    const video = videoRef.current;
    if (!target || !video) return;

    if (typeof IntersectionObserver === 'undefined') {
      void video.play?.()?.catch?.(() => {});
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        const isVisible = entries.some((entry) => entry.isIntersecting);
        if (isVisible) {
          void video.play?.()?.catch?.(() => {});
        } else {
          video.pause?.();
        }
      },
      { threshold: 0.1 }
    );

    observer.observe(target);
    return () => {
      observer.disconnect();
      video.pause?.();
    };
  }, [useStaticOnly]);

  // Accessible modal lifecycle: focus placement, Tab focus trap, Escape close, body scroll lock, focus restoration
  useEffect(() => {
    if (!legalModal) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const focusTimer = window.setTimeout(() => {
      modalCloseRef.current?.focus();
    }, 20);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setLegalModal(null);
        return;
      }

      if (e.key === 'Tab' && modalRef.current) {
        const focusables = Array.from(
          modalRef.current.querySelectorAll<HTMLElement>(
            'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        );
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
      lastTriggerRef.current?.focus();
    };
  }, [legalModal]);

  const openLegalModal = (kind: 'privacy' | 'terms', e: React.MouseEvent<HTMLButtonElement>) => {
    lastTriggerRef.current = e.currentTarget;
    setLegalModal(kind);
  };

  const handleStartFree = () => navigate('/login', { state: { showSignup: true } });

  return (
    <>
      {/* Bottom CTA with optimized login-bg-footer.mp4 backdrop */}
      <section
        ref={sectionRef}
        className="relative isolate overflow-hidden py-24 sm:py-32 border-t border-border bg-[#1e1e1c]"
      >
        <div
          className="absolute inset-0 z-0 pointer-events-none overflow-hidden"
          aria-hidden="true"
        >
          <img
            src={FOOTER_CTA_POSTER_SRC}
            alt=""
            decoding="async"
            data-testid="footer-cta-poster"
            className="absolute inset-0 w-full h-full object-cover"
          />
          {!useStaticOnly && (
            <video
              ref={videoRef}
              autoPlay
              loop
              muted
              playsInline
              preload="metadata"
              poster={FOOTER_CTA_POSTER_SRC}
              data-testid="footer-cta-video"
              onLoadedData={() => setVideoReady(true)}
              onError={() => {
                setVideoReady(false);
                setUseStaticOnly(true);
              }}
              className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-500 ${
                videoReady ? 'opacity-100' : 'opacity-0'
              }`}
            >
              <source src={FOOTER_CTA_VIDEO_SRC} type="video/mp4" />
            </video>
          )}
          {/* Flat contrast scrim */}
          <div className="absolute inset-0 bg-[#1e1e1c]/65" />
        </div>

        <div ref={ctaRef} className="relative z-10 max-w-6xl mx-auto px-4 sm:px-6">
          <div className="max-w-[680px] mx-auto text-center space-y-6">
            <h2
              data-anime
              className="text-3xl sm:text-4xl font-heading font-bold text-[#d8cbbc] text-balance"
            >
              Ready to test yourself on your own notes?
            </h2>
            <p
              data-anime
              className="text-base text-[#d8cbbc]/85 leading-relaxed text-pretty max-w-xl mx-auto"
            >
              Upload your first document and generate a timed practice exam in under a minute.
            </p>
            <div data-anime className="flex flex-col items-center gap-3 pt-2">
              <button
                ref={startBtnRef}
                type="button"
                onClick={handleStartFree}
                className="inline-flex items-center px-6 py-3 rounded-none border border-[#d8cbbc] bg-[#d8cbbc] text-[#1e1e1c] text-base font-semibold transition-[background-color,transform] duration-150 ease-ui hover:bg-[#e2d7ca] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d8cbbc] focus-visible:ring-offset-2 focus-visible:ring-offset-[#1e1e1c]"
              >
                Start free
              </button>
              <p className="text-xs text-[#d8cbbc]/80">
                Free to start · No credit card required
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-border bg-base py-12">
        <div className="max-w-6xl mx-auto px-4 sm:px-6">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-8 pb-10 border-b border-border">
            {/* Brand */}
            <div className="col-span-2 sm:col-span-1 space-y-3">
              <div className="flex items-center gap-2.5">
                <AppIcon className="size-6 rounded-full shrink-0" />
                <p
                  className="font-['Preospe'] font-bold text-lg text-text-1"
                  style={{ fontFamily: "'Preospe', sans-serif" }}
                >
                  Somma
                </p>
              </div>
              <p className="text-xs text-text-2 leading-relaxed max-w-[220px]">
                Somma Study Partner. Built for focused revision and exam preparation.
              </p>
            </div>

            {/* Product — semantic anchor links with comfortable touch targets */}
            <div className="space-y-2">
              <p className="text-xs font-semibold text-text-1">Product</p>
              <ul className="space-y-0.5 text-xs text-text-2">
                <li>
                  <a
                    href="#how-it-works"
                    className="inline-flex items-center py-2 hover:text-text-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    How it works
                  </a>
                </li>
                <li>
                  <a
                    href="#features"
                    className="inline-flex items-center py-2 hover:text-text-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    Features
                  </a>
                </li>
                <li>
                  <a
                    href="#study-workflows"
                    className="inline-flex items-center py-2 hover:text-text-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    Study workflows
                  </a>
                </li>
                <li>
                  <a
                    href="#faq"
                    className="inline-flex items-center py-2 hover:text-text-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    FAQ
                  </a>
                </li>
              </ul>
            </div>

            {/* Account */}
            <div className="space-y-2">
              <p className="text-xs font-semibold text-text-1">Account</p>
              <ul className="space-y-0.5 text-xs text-text-2">
                <li>
                  <button
                    type="button"
                    onClick={() => navigate('/login')}
                    className="inline-flex items-center py-2 border-0 bg-transparent hover:text-text-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    Sign in
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={handleStartFree}
                    className="inline-flex items-center py-2 border-0 bg-transparent hover:text-text-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    Create free account
                  </button>
                </li>
              </ul>
            </div>

            {/* Legal */}
            <div className="space-y-2">
              <p className="text-xs font-semibold text-text-1">Legal</p>
              <ul className="space-y-0.5 text-xs text-text-2">
                <li>
                  <button
                    type="button"
                    onClick={(e) => openLegalModal('privacy', e)}
                    className="inline-flex items-center py-2 border-0 bg-transparent hover:text-text-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    Privacy policy
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={(e) => openLegalModal('terms', e)}
                    className="inline-flex items-center py-2 border-0 bg-transparent hover:text-text-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    Terms of service
                  </button>
                </li>
              </ul>
            </div>
          </div>

          <div className="pt-8 text-xs text-text-3 flex flex-wrap items-center justify-between gap-2">
            <p>Copyright 2026 Somma Study Partner. All rights reserved.</p>
            <a
              href="mailto:adeptswe@gmail.com"
              className="hover:text-text-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Contact: adeptswe@gmail.com
            </a>
          </div>
        </div>
      </footer>

      {/* Legal modal with focus trap, scroll lock, and 44x44px close target */}
      <AnimatePresence>
        {legalModal && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-base/80 backdrop-blur-md"
            role="dialog"
            aria-modal="true"
            aria-labelledby="legal-modal-title"
            onClick={() => setLegalModal(null)}
          >
            <motion.div
              ref={modalRef}
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              className="w-full max-w-md rounded-none border border-border bg-surface-1 p-6 space-y-4 max-h-[80vh] overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h3
                    id="legal-modal-title"
                    className="text-base font-heading font-bold text-text-1"
                  >
                    {legalModal === 'privacy' ? 'Privacy policy' : 'Terms of service'}
                  </h3>
                  <p className="text-xs font-mono text-text-3 mt-0.5">
                    Effective: December 2026
                  </p>
                </div>
                <button
                  ref={modalCloseRef}
                  type="button"
                  onClick={() => setLegalModal(null)}
                  className="inline-flex size-11 items-center justify-center rounded-none text-text-2 hover:text-text-1 hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring border border-transparent"
                  aria-label="Close"
                >
                  <X className="size-4" aria-hidden="true" />
                </button>
              </div>

              <div className="text-sm text-text-2 space-y-3 leading-relaxed">
                {legalModal === 'privacy' ? (
                  <>
                    <p>
                      Your academic files belong to you. Uploaded presentations, syllabi, and
                      notes are processed only to build your practice exams and review
                      explanations.
                    </p>
                    <p>
                      We do not sell or distribute your coursework or study history. Sessions
                      and mastery stats stay private to your account.
                    </p>
                    <p>
                      Optional proctored exam mode runs face verification locally inside your
                      browser. No webcam photos are uploaded; if you opt in and consent, Somma
                      stores only a 128-number face embedding on your account, which you can delete
                      anytime in Settings.
                    </p>
                    <p>
                      You can delete uploaded documents, your face profile, or your account at any
                      time. Privacy inquiries:{' '}
                      <a
                        href="mailto:adeptswe@gmail.com"
                        className="underline underline-offset-2 text-text-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        adeptswe@gmail.com
                      </a>
                      .
                    </p>
                  </>
                ) : (
                  <>
                    <p>
                      By using Somma you agree to use the platform for personal study and
                      educational practice.
                    </p>
                    <p>
                      You confirm you have the right to study the documents you upload. Somma
                      supports retention through retrieval practice.
                    </p>
                    <p>
                      Attempts to disrupt service, scrape content, or automate unauthorized
                      requests are not permitted. Support:{' '}
                      <a
                        href="mailto:adeptswe@gmail.com"
                        className="underline underline-offset-2 text-text-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        adeptswe@gmail.com
                      </a>
                      .
                    </p>
                  </>
                )}
              </div>

              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  onClick={() => setLegalModal(null)}
                  className="px-4 py-2.5 rounded-none border border-primary bg-primary text-primary-foreground text-sm font-semibold hover:opacity-90 transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  Close
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </>
  );
};

export default LandingFooter;
