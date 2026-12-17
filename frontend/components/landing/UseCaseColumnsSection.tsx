import React from 'react';
import { CalendarDays, BookMarked, Target } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useAnimeEntrance } from './useAnimeEntrance';

interface ColData {
  icon: LucideIcon;
  cadence: string;
  title: string;
  body: string;
}

const COLUMNS: ColData[] = [
  {
    icon: CalendarDays,
    cadence: 'After lecture',
    title: 'Weekly lecture review',
    body: 'Upload slides right after class and run a 10-minute recall drill while concepts are fresh.',
  },
  {
    icon: BookMarked,
    cadence: 'Before exams',
    title: 'Midterm and final prep',
    body: 'Combine notes from across the semester into one timed exam with multiple-choice and written grading.',
  },
  {
    icon: Target,
    cadence: 'Night before',
    title: 'Weakness drills',
    body: 'Short on time? Open Analytics and quiz only the low-accuracy topics you missed on earlier attempts.',
  },
];

const CAPABILITY_PROOF = [
  { label: 'Supported files', value: 'PDF, DOCX, Slides, Images & Text' },
  { label: 'Answer verification', value: 'Fact-checked with external reference links' },
  { label: 'Optional proctoring', value: '100% browser-local, zero webcam uploads' },
  { label: 'Pricing', value: 'Free to start · No credit card required' },
];

export const UseCaseColumnsSection: React.FC = () => {
  const sectionRef = useAnimeEntrance<HTMLDivElement>('[data-anime]', {
    translateY: 16,
    duration: 380,
    stagger: 45,
  });

  return (
    <section id="study-workflows" className="scroll-mt-20 py-24 sm:py-32 border-t border-border bg-base">
      <div ref={sectionRef} className="max-w-6xl mx-auto px-4 sm:px-6">
        <div data-anime className="max-w-xl mb-14">
          <h2 className="text-3xl sm:text-4xl font-heading font-bold text-text-1">
            How students use Somma through the semester.
          </h2>
        </div>

        {/* Borderless editorial columns separated by hairline dividers — distinct from bento cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-border border-y border-border">
          {COLUMNS.map((col) => {
            const Icon = col.icon;
            return (
              <div
                key={col.title}
                data-anime
                className="py-8 sm:py-10 sm:px-8 first:sm:pl-0 last:sm:pr-0 flex flex-col gap-4"
              >
                <div className="flex items-center justify-between gap-3">
                  <Icon className="size-5 text-text-1" aria-hidden="true" />
                  <span className="font-mono text-xs uppercase tracking-wider text-text-3">
                    {col.cadence}
                  </span>
                </div>
                <div className="space-y-2">
                  <h3 className="text-lg font-heading font-bold text-text-1">
                    {col.title}
                  </h3>
                  <p className="text-sm text-text-2 leading-relaxed">{col.body}</p>
                </div>
              </div>
            );
          })}
        </div>

        {/* Factual capability & trust summary strip */}
        <dl
          data-anime
          className="mt-10 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6"
        >
          {CAPABILITY_PROOF.map((item) => (
            <div key={item.label} className="space-y-1">
              <dt className="font-mono text-xs uppercase tracking-wider text-text-3">
                {item.label}
              </dt>
              <dd className="text-sm font-medium text-text-1 leading-snug">
                {item.value}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
};

export default UseCaseColumnsSection;
