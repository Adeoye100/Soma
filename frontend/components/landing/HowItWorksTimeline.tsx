import React from 'react';
import { Upload, Settings, Timer, CheckSquare } from 'lucide-react';
import { useAnimeEntrance } from './useAnimeEntrance';

const STEPS = [
  {
    number: '01',
    icon: Upload,
    title: 'Upload your files.',
    body: 'Add lecture slides, PDFs, Word docs, or handwritten note photos up to 50 MB. Somma reads text and scanned pages with OCR.',
  },
  {
    number: '02',
    icon: Settings,
    title: 'Set up your exam.',
    body: 'Choose your topics, difficulty, question format, time limit, and optional browser-local proctoring.',
  },
  {
    number: '03',
    icon: Timer,
    title: 'Take the timed test.',
    body: 'Answer questions against a live countdown timer with automatic progress saving across refreshes.',
  },
  {
    number: '04',
    icon: CheckSquare,
    title: 'Review answers and links.',
    body: 'See your score right away with clear explanations, verified external reference links, and weak topics to revise next.',
  },
];

export const HowItWorksTimeline: React.FC = () => {
  const sectionRef = useAnimeEntrance<HTMLDivElement>('[data-anime]', {
    translateY: 16,
    duration: 380,
    stagger: 45,
  });

  return (
    <section id="how-it-works" className="scroll-mt-20 py-24 sm:py-32 border-t border-border bg-base">
      <div ref={sectionRef} className="max-w-6xl mx-auto px-4 sm:px-6">
        {/* Heading */}
        <div data-anime className="max-w-xl mb-16">
          <h2 className="text-3xl sm:text-4xl font-heading font-bold text-text-1">
            From lecture notes to a graded practice exam in four steps.
          </h2>
        </div>

        {/* Open numbered editorial rail — distinct from bordered bento cards */}
        <ol className="relative grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-10 lg:gap-8">
          {/* Desktop horizontal connecting hairline */}
          <div
            aria-hidden="true"
            className="hidden lg:block absolute top-5 left-0 right-0 h-px bg-border"
          />

          {STEPS.map((step) => {
            const Icon = step.icon;
            return (
              <li
                key={step.number}
                data-anime
                className="relative flex flex-col gap-5 pt-1"
              >
                <div className="relative z-10 flex items-center gap-3">
                  <div className="size-10 rounded-none border border-border bg-base flex items-center justify-center shrink-0">
                    <Icon className="size-4 text-text-1" aria-hidden="true" />
                  </div>
                  <span
                    className="font-mono text-xs font-semibold tracking-wider text-text-3 bg-base pr-2"
                    aria-label={`Step ${Number(step.number)}`}
                  >
                    {step.number}
                  </span>
                </div>

                <div className="space-y-2">
                  <h3 className="text-lg font-heading font-bold text-text-1">
                    {step.title}
                  </h3>
                  <p className="text-sm text-text-2 leading-relaxed">{step.body}</p>
                </div>
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
};

export default HowItWorksTimeline;
