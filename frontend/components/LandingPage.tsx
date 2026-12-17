import React from 'react';
import LandingNav from './landing/LandingNav';
import HeroSection from './landing/HeroSection';
import HowItWorksTimeline from './landing/HowItWorksTimeline';
import BentoFeatureGrid from './landing/BentoFeatureGrid';
import UseCaseColumnsSection from './landing/UseCaseColumnsSection';
import FaqSection from './landing/FaqSection';
import LandingFooter from './landing/LandingFooter';

export const LandingPage: React.FC = () => {
  const scrollToDemo = () => {
    const el = document.getElementById('demo-preview');
    if (!el || typeof el.scrollIntoView !== 'function') return;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    el.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'center' });
  };

  return (
    <div className="min-h-screen bg-base text-text-1 transition-colors duration-200">
      {/* Skip link */}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[100] focus:px-4 focus:py-2 focus:bg-primary focus:text-primary-foreground focus:rounded-none focus:outline-none text-xs font-semibold"
      >
        Skip to content
      </a>

      {/* Sticky header navigation */}
      <LandingNav />

      {/* Main landing content */}
      <main id="main-content" className="landing-content">
        <HeroSection onScrollToDemo={scrollToDemo} />
        <HowItWorksTimeline />
        <BentoFeatureGrid />
        <UseCaseColumnsSection />
        <FaqSection />
        <LandingFooter />
      </main>
    </div>
  );
};

export default LandingPage;
