import React, { useState, useEffect, useRef } from 'react';
import { motion, useInView } from 'framer-motion';
import { BookOpen, PenLine, Clock, BarChart2 } from 'lucide-react';
import { useAnimeEntrance } from './useAnimeEntrance';
import { useTactile3DTilt } from '../../utils/animeMotion';
import { SpotlightCard } from '@/components/ui/motion-primitives';

interface CardProps {
  children: React.ReactNode;
  className?: string;
}

function BentoCard({ children, className = '' }: Omit<CardProps, 'delay'>) {
  const cardRef = useTactile3DTilt<HTMLDivElement>({ maxTilt: 3, scale: 1.01 });

  return (
    <SpotlightCard
      ref={cardRef}
      data-anime
      className={`group rounded-none border border-border bg-surface-1 transition-[border-color] duration-200 ease-ui hover:border-primary/50 ${className}`}
    >
      {children}
    </SpotlightCard>
  );
}

function SyllabusCard() {
  const [hoveredChunk, setHoveredChunk] = useState<number | null>(null);
  const chunks = [
    { label: 'Normalisation', topic: 'SEN 203 · p.4' },
    { label: 'B-Tree indexing', topic: 'SEN 203 · p.12' },
    { label: 'Transaction isolation', topic: 'SEN 203 · p.19' },
  ];

  return (
    <div className="p-6 h-full flex flex-col gap-5">
      <div className="flex items-start gap-3">
        <div className="size-9 rounded-none border border-border bg-surface-2 flex items-center justify-center shrink-0">
          <BookOpen className="size-4 text-text-1" aria-hidden="true" />
        </div>
        <div>
          <h3 className="text-base font-heading font-bold text-text-1">
            Grounded and fact-checked
          </h3>
          <p className="mt-1 text-sm text-text-2 leading-relaxed">
            Questions come from your files, cross-checked against external references you can open after submitting.
          </p>
        </div>
      </div>

      <div className="mt-auto space-y-1.5" role="list" aria-label="Sample source chunks">
        {chunks.map((chunk, i) => (
          <div
            key={i}
            role="listitem"
            onMouseEnter={() => setHoveredChunk(i)}
            onMouseLeave={() => setHoveredChunk(null)}
            onFocus={() => setHoveredChunk(i)}
            onBlur={() => setHoveredChunk(null)}
            tabIndex={0}
            className={`flex items-center justify-between px-3 py-2 rounded-none border transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-default ${
              hoveredChunk === i
                ? 'border-primary bg-surface-3'
                : 'border-border bg-surface-2'
            }`}
          >
            <span className="text-xs font-medium text-text-1">{chunk.label}</span>
            <span className="text-[11px] font-mono text-text-3">{chunk.topic}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function GradingCard() {
  const [score, setScore] = useState(0);
  const mounted = useRef(false);
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, margin: '-40px' });

  useEffect(() => {
    if (!inView || mounted.current) return;
    mounted.current = true;
    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) {
      setScore(78);
      return;
    }
    let frame: number;
    let start: number | null = null;
    const target = 78;
    const duration = 900;

    const animate = (timestamp: number) => {
      if (!start) start = timestamp;
      const progress = Math.min((timestamp - start) / duration, 1);
      setScore(Math.round(progress * target));
      if (progress < 1) frame = requestAnimationFrame(animate);
    };
    frame = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(frame);
  }, [inView]);

  return (
    <div ref={ref} className="p-6 h-full flex flex-col gap-5">
      <div className="flex items-start gap-3">
        <div className="size-9 rounded-none border border-border bg-surface-2 flex items-center justify-center shrink-0">
          <PenLine className="size-4 text-text-1" aria-hidden="true" />
        </div>
        <div>
          <h3 className="text-base font-heading font-bold text-text-1">
            Objective and written grading
          </h3>
          <p className="mt-1 text-sm text-text-2 leading-relaxed">
            Multiple-choice questions grade right away. Written answers receive partial credit and clear feedback on what to fix.
          </p>
        </div>
      </div>

      <div className="mt-auto rounded-none border border-border bg-surface-2 p-4 space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs text-text-2">Written response score</span>
          <span
            className="font-mono text-sm font-bold text-text-1 tabular-nums"
            aria-label={`Score: ${score} out of 100`}
          >
            {score}
            <span className="text-text-3 font-normal">/100</span>
          </span>
        </div>
        <div className="h-1.5 w-full rounded-none bg-surface-3 overflow-hidden border border-border" role="progressbar" aria-valuenow={score} aria-valuemin={0} aria-valuemax={100}>
          <div
            className="h-full rounded-none bg-primary transition-all duration-700"
            style={{ width: `${score}%` }}
          />
        </div>
        <p className="text-[11px] text-text-3">
          Partial credit awarded. Missing: example of write-ahead logging.
        </p>
      </div>
    </div>
  );
}

function TimerCard() {
  const [seconds, setSeconds] = useState(14 * 60 + 22);

  useEffect(() => {
    const id = window.setInterval(() => {
      setSeconds((s) => (s > 0 ? s - 1 : 14 * 60 + 22));
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;

  return (
    <div className="p-6 h-full flex flex-col gap-5">
      <div className="flex items-start gap-3">
        <div className="size-9 rounded-none border border-border bg-surface-2 flex items-center justify-center shrink-0">
          <Clock className="size-4 text-text-1" aria-hidden="true" />
        </div>
        <div>
          <h3 className="text-base font-heading font-bold text-text-1">
            Live exam timer
          </h3>
          <p className="mt-1 text-sm text-text-2 leading-relaxed">
            Practice at exam pace. When time runs out, Somma submits and grades your completed answers.
          </p>
        </div>
      </div>

      <div className="mt-auto flex items-center justify-center rounded-none border border-border bg-surface-2 py-5">
        <div
          className="font-mono text-4xl font-bold tabular-nums text-text-1 tracking-tight"
          style={{ fontVariantNumeric: 'tabular-nums' }}
          aria-label={`${mins} minutes ${secs} seconds remaining`}
          aria-live="off"
        >
          {String(mins).padStart(2, '0')}
          <span className="text-text-3 mx-0.5">:</span>
          {String(secs).padStart(2, '0')}
        </div>
      </div>
    </div>
  );
}

type MasteryLevel = 'Weak' | 'Developing' | 'Mastered';

const MASTERY_TOPICS: { label: string; level: MasteryLevel; pct: number }[] = [
  { label: 'B-Tree indexing', level: 'Mastered', pct: 92 },
  { label: 'Normalisation (1NF-3NF)', level: 'Developing', pct: 61 },
  { label: 'Transaction isolation', level: 'Weak', pct: 34 },
  { label: 'Query optimisation', level: 'Developing', pct: 55 },
];

const LEVEL_COLOR: Record<MasteryLevel, string> = {
  Mastered: 'var(--color-text-1)',
  Developing: 'var(--color-text-2)',
  Weak: 'var(--color-text-3)',
};

function MasteryCard() {
  return (
    <div className="p-6 h-full flex flex-col gap-5">
      <div className="flex items-start gap-3">
        <div className="size-9 rounded-none border border-border bg-surface-2 flex items-center justify-center shrink-0">
          <BarChart2 className="size-4 text-text-1" aria-hidden="true" />
        </div>
        <div>
          <h3 className="text-base font-heading font-bold text-text-1">
            Topic mastery tracking
          </h3>
          <p className="mt-1 text-sm text-text-2 leading-relaxed">
            Track accuracy across attempts and see which topics are weak, developing, or mastered.
          </p>
        </div>
      </div>

      <div className="mt-auto space-y-2" role="list" aria-label="Topic mastery levels">
        {MASTERY_TOPICS.map((topic) => (
          <div key={topic.label} role="listitem" className="space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-text-1">{topic.label}</span>
              <span
                className="text-[11px] font-semibold"
                style={{ color: LEVEL_COLOR[topic.level] }}
              >
                {topic.level}
              </span>
            </div>
            <div className="h-1 w-full rounded-none bg-surface-3 overflow-hidden border border-border" role="progressbar" aria-valuenow={topic.pct} aria-valuemin={0} aria-valuemax={100} aria-label={`${topic.label}: ${topic.pct}%`}>
              <div
                className="h-full rounded-none transition-all duration-500"
                style={{
                  width: `${topic.pct}%`,
                  background: LEVEL_COLOR[topic.level],
                }}
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export const BentoFeatureGrid: React.FC = () => {
  const sectionRef = useAnimeEntrance<HTMLDivElement>('[data-anime]', {
    translateY: 28,
    duration: 600,
    stagger: 80,
  });

  return (
    <section id="features" className="py-24 sm:py-32 border-t border-border">
      <div ref={sectionRef} className="max-w-6xl mx-auto px-4 sm:px-6">
        {/* Section heading */}
        <div data-anime className="max-w-xl mb-14">
          <h2 className="text-3xl sm:text-4xl font-heading font-bold text-text-1">
            Built for how exams actually work.
          </h2>
          <p className="mt-3 text-base text-text-2 leading-relaxed">
            Four focused tools for turning study notes into exam readiness.
          </p>
        </div>

        {/* Asymmetric 2x2 bento grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <BentoCard>
            <SyllabusCard />
          </BentoCard>

          <BentoCard>
            <GradingCard />
          </BentoCard>

          <BentoCard>
            <TimerCard />
          </BentoCard>

          <BentoCard>
            <MasteryCard />
          </BentoCard>
        </div>
      </div>
    </section>
  );
};

export default BentoFeatureGrid;
