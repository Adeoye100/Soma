import React from 'react';
import { CalendarDays, BookMarked, Target } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useAnimeEntrance } from './useAnimeEntrance';
import { useTactile3DTilt } from '../../utils/animeMotion';
import { SpotlightCard } from '@/components/ui/motion-primitives';

interface ColData {
  icon: LucideIcon;
  title: string;
  body: string;
}

const COLUMNS: ColData[] = [
  {
    icon: CalendarDays,
    title: 'Weekly lecture review',
    body: "Upload slides after class and run a 10-minute quiz while the material is fresh.",
  },
  {
    icon: BookMarked,
    title: 'Midterm and final prep',
    body: 'Combine notes from the semester into one timed exam with multiple-choice and written questions.',
  },
  {
    icon: Target,
    title: 'Weakness drills',
    body: 'Short on time? Check Analytics and quiz only the topics you missed before.',
  },
];

function ColumnCard({ col }: { col: ColData }) {
  const cardRef = useTactile3DTilt<HTMLDivElement>({ maxTilt: 3, scale: 1.01 });
  const Icon = col.icon;

  return (
    <SpotlightCard
      ref={cardRef}
      data-anime
      className="p-6 rounded-none border border-border bg-surface-1/80 backdrop-blur-sm transition-[border-color] duration-200 ease-ui hover:border-primary/50"
    >
      <div className="flex flex-col gap-4 h-full">
        <div className="size-9 rounded-none border border-border bg-surface-2 flex items-center justify-center shrink-0">
          <Icon className="size-4 text-text-1" aria-hidden="true" />
        </div>
        <div>
          <h3 className="text-base font-heading font-bold text-text-1 mb-2">
            {col.title}
          </h3>
          <p className="text-sm text-text-2 leading-relaxed">{col.body}</p>
        </div>
      </div>
    </SpotlightCard>
  );
}

export const UseCaseColumnsSection: React.FC = () => {
  const sectionRef = useAnimeEntrance<HTMLDivElement>('[data-anime]', {
    translateY: 28,
    duration: 580,
    stagger: 90,
  });

  return (
    <section id="exam-modes" className="py-24 sm:py-32 border-t border-border">
      <div ref={sectionRef} className="max-w-6xl mx-auto px-4 sm:px-6">
        <div data-anime className="max-w-xl mb-14">
          <h2 className="text-3xl sm:text-4xl font-heading font-bold text-text-1">
            How students use Somma through the semester.
          </h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
          {COLUMNS.map((col) => (
            <ColumnCard key={col.title} col={col} />
          ))}
        </div>
      </div>
    </section>
  );
};

export default UseCaseColumnsSection;
