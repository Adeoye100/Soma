import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Pause, Play } from 'lucide-react';
import InteractiveExamPreview, { type PreviewTabId } from './InteractiveExamPreview';
import VideoBackground, { shouldUseStaticFallback } from './VideoBackground';
import { animeHeroIn } from './useAnimeEntrance';
import { useMagneticHover } from '../../utils/animeMotion';

interface HeroSectionProps {
  onScrollToDemo?: () => void;
}

const HEADLINE_WORDS = [
  'Turn', 'your', 'course', 'notes', 'into',
  'practice', 'exams', 'that', 'test', 'what', 'you', 'know.',
];

export const HeroSection: React.FC<HeroSectionProps> = ({ onScrollToDemo }) => {
  const navigate = useNavigate();
  const containerRef = useRef<HTMLDivElement>(null);
  const firstOptionRef = useRef<HTMLButtonElement | null>(null);
  const [previewTab, setPreviewTab] = useState<PreviewTabId>('session');
  const [bgPaused, setBgPaused] = useState<boolean>(() => shouldUseStaticFallback());
  const primaryBtnRef = useMagneticHover<HTMLButtonElement>({ strength: 6 });
  const secondaryBtnRef = useMagneticHover<HTMLButtonElement>({ strength: 5 });

  const handleStartFree = () => navigate('/login', { state: { showSignup: true } });

  const handleTrySample = () => {
    setPreviewTab('session');
    onScrollToDemo?.();
    // Focus the live MCQ option after tab activation / scroll
    window.setTimeout(() => {
      firstOptionRef.current?.focus({ preventScroll: true });
    }, 60);
  };

  useEffect(() => {
    if (!containerRef.current) return;
    animeHeroIn(containerRef.current);
  }, []);

  return (
    <section className="relative isolate pt-28 pb-20 sm:pt-36 sm:pb-28 overflow-hidden bg-base">
      {/* Confined hero ASCII background with smooth fade into solid base below */}
      <VideoBackground contained paused={bgPaused} />

      <div ref={containerRef} className="relative z-10 max-w-6xl mx-auto px-4 sm:px-6">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-8 items-center">
          {/* Left: copy block */}
          <div className="lg:col-span-6 space-y-6">
            {/* Headline — immediate LCP visibility, leading-[1.12] prevents descender clipping */}
            <h1
              className="text-5xl sm:text-6xl lg:text-[4rem] leading-[1.12] tracking-tight font-bold text-text-1"
              style={{
                fontFamily: "'ITC Garamond Std', 'ITCGaramond', Garamond, Georgia, serif",
                maxWidth: '680px',
              }}
            >
              {HEADLINE_WORDS.map((word, i) => (
                <span
                  key={i}
                  className="inline-block overflow-hidden pb-[0.08em] -mb-[0.08em]"
                  style={{ marginRight: '0.26em' }}
                >
                  <span data-hero-word className="inline-block text-text-1">
                    {word}
                  </span>
                </span>
              ))}
            </h1>

            {/* Subheadline — universal academic formats */}
            <p
              data-hero-sub
              className="text-base sm:text-lg text-text-2 leading-relaxed"
              style={{ maxWidth: '520px' }}
            >
              Upload lecture slides, PDFs, handwritten note photos, or Word docs. Somma builds
              timed practice exams in under a minute, fact-checks answers with verified reference
              links, and tracks weak topics.
            </p>

            {/* CTAs + cost/privacy reassurance */}
            <div className="space-y-3 pt-1">
              <div className="flex flex-wrap items-center gap-3">
                <button
                  ref={primaryBtnRef}
                  type="button"
                  data-hero-cta
                  onClick={handleStartFree}
                  className="inline-flex items-center px-5 py-2.5 rounded-none border border-primary bg-primary text-primary-foreground text-sm font-semibold transition-all duration-150 hover:opacity-90 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-base"
                >
                  Start free
                </button>

                <button
                  ref={secondaryBtnRef}
                  type="button"
                  data-hero-cta
                  onClick={handleTrySample}
                  className="inline-flex items-center px-5 py-2.5 rounded-none border border-border text-sm font-semibold text-text-1 bg-surface-1/80 backdrop-blur-sm transition-all duration-150 hover:bg-surface-2 hover:border-primary/60 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-base"
                >
                  Try a sample exam
                </button>
              </div>

              <p className="text-xs text-text-3">
                Free to start · No credit card required · Notes stay private
              </p>
            </div>
          </div>

          {/* Right: 3-tab multi-subject preview */}
          <div
            id="demo-preview"
            data-hero-cta
            className="lg:col-span-6 w-full scroll-mt-20"
          >
            <InteractiveExamPreview
              activeTab={previewTab}
              onTabChange={setPreviewTab}
              firstOptionRef={firstOptionRef}
            />
          </div>
        </div>
      </div>

      {/* WCAG 2.2.2 pause/play control for decorative background motion */}
      <div className="relative z-10 max-w-6xl mx-auto px-4 sm:px-6 mt-8 flex justify-end">
        <button
          type="button"
          onClick={() => setBgPaused((v) => !v)}
          aria-pressed={bgPaused}
          aria-label={bgPaused ? 'Play background animation' : 'Pause background animation'}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-mono text-text-2 border border-border bg-base/80 hover:text-text-1 hover:border-primary/60 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {bgPaused ? (
            <>
              <Play className="size-3" aria-hidden="true" />
              <span>Play motion</span>
            </>
          ) : (
            <>
              <Pause className="size-3" aria-hidden="true" />
              <span>Pause motion</span>
            </>
          )}
        </button>
      </div>
    </section>
  );
};

export default HeroSection;
