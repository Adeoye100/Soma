import React from 'react';
import { Upload, Settings, Timer, CheckSquare } from 'lucide-react';
import { useAnimeEntrance } from './useAnimeEntrance';
import { useTactile3DTilt } from '../../utils/animeMotion';
import { SpotlightCard } from '@/components/ui/motion-primitives';

const STEPS = [
  {
    number: 1,
    icon: Upload,
    title: 'Upload your files.',
    body: 'Add PDFs, Word docs, text, Markdown, or note photos up to 50 MB. Somma reads text and scanned pages with OCR.',
  },
  {
    number: 2,
    icon: Settings,
    title: 'Set up your exam.',
    body: 'Choose your topics, difficulty, question format, and time limit.',
  },
  {
    number: 3,
    icon: Timer,
    title: 'Take the timed test.',
    body: 'Answer questions against a live countdown timer without distractions.',
  },
  {
    number: 4,
    icon: CheckSquare,
    title: 'Review answers and links.',
    body: 'See your score right away with clear explanations, verified reference links, and weak topics to revise next.',
  },
];

function StepCard({ step }: { step: (typeof STEPS)[number] }) {
  const cardRef = useTactile3DTilt<HTMLDivElement>({ maxTilt: 3, scale: 1.01 });
  const Icon = step.icon;

  return (
    <SpotlightCard
      ref={cardRef}
      data-anime
      className="rounded-none border border-border bg-surface-1/80 backdrop-blur-sm p-6 transition-[border-color] duration-200 ease-ui hover:border-primary/50"
    >
      <div className="flex flex-col gap-4 h-full">
        {/* Step number + icon */}
        <div className="flex items-center justify-between">
          <div className="size-9 rounded-none border border-border bg-surface-2 flex items-center justify-center">
            <Icon className="size-4 text-text-1" aria-hidden="true" />
          </div>
          <span className="font-mono text-xs font-bold text-text-1" aria-label={`Step ${step.number}`}>
            {step.number}
          </span>
        </div>

        {/* Content */}
        <div>
          <h3 className="text-base font-heading font-bold text-text-1 mb-2">
            {step.title}
          </h3>
          <p className="text-sm text-text-2 leading-relaxed">{step.body}</p>
        </div>
      </div>
    </SpotlightCard>
  );
}

export const HowItWorksTimeline: React.FC = () => {
  const sectionRef = useAnimeEntrance<HTMLDivElement>('[data-anime]', {
    translateY: 30,
    duration: 580,
    stagger: 90,
  });

  return (
    <section id="how-it-works" className="py-24 sm:py-32 border-t border-border">
      <div ref={sectionRef} className="max-w-6xl mx-auto px-4 sm:px-6">
        {/* Heading */}
        <div data-anime className="max-w-xl mb-14">
          <h2 className="text-3xl sm:text-4xl font-heading font-bold text-text-1">
            From raw files to an adaptive study plan in four steps.
          </h2>
        </div>

        {/* Steps grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 relative">
          {STEPS.map((step) => (
            <StepCard key={step.number} step={step} />
          ))}
        </div>
      </div>
    </section>
  );
};

export default HowItWorksTimeline;
