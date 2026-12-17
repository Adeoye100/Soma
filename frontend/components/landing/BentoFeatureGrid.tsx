import React, { useState, useEffect, useRef } from 'react';
import { useInView } from 'framer-motion';
import { BookOpen, PenLine, Clock, BarChart2, AlertTriangle, CheckCircle2, Shield } from 'lucide-react';
import { useAnimeEntrance } from './useAnimeEntrance';

interface CardProps {
  children: React.ReactNode;
  className?: string;
}

function BentoPanel({ children, className = '' }: CardProps) {
  return (
    <div
      data-anime
      className={`rounded-none border border-border bg-surface-1 ${className}`}
    >
      {children}
    </div>
  );
}

function SyllabusCard() {
  const chunks = [
    { label: 'Oxidative phosphorylation', topic: 'BIO 201 · slide 18' },
    { label: 'Postal acceptance rule', topic: 'LAW 104 · p.9' },
    { label: 'Fiscal multiplier effects', topic: 'ECO 102 · ch.4' },
  ];

  return (
    <div className="p-6 sm:p-7 h-full flex flex-col gap-5">
      <div className="flex items-start gap-3">
        <div className="size-9 rounded-none border border-border bg-surface-2 flex items-center justify-center shrink-0">
          <BookOpen className="size-4 text-text-1" aria-hidden="true" />
        </div>
        <div>
          <h3 className="text-lg font-heading font-bold text-text-1">
            Grounded and fact-checked
          </h3>
          <p className="mt-1 text-sm text-text-2 leading-relaxed">
            Questions come directly from your files across any discipline, cross-checked against external references you can open after submitting.
          </p>
        </div>
      </div>

      <ul className="mt-auto space-y-2" aria-label="Sample indexed study passages">
        {chunks.map((chunk) => (
          <li
            key={chunk.label}
            className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-none border border-border bg-surface-2"
          >
            <span className="text-xs font-medium text-text-1">{chunk.label}</span>
            <span className="text-xs font-mono text-text-3 shrink-0">{chunk.topic}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function GradingCard() {
  const [score, setScore] = useState(78);
  const animatedOnce = useRef(false);
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, margin: '-40px' });

  useEffect(() => {
    if (!inView || animatedOnce.current) return;
    animatedOnce.current = true;
    const prefersReduced = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    if (prefersReduced) {
      setScore(78);
      return;
    }

    let frame = 0;
    let start: number | null = null;
    const target = 78;
    const duration = 650;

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
    <div ref={ref} className="p-6 sm:p-7 h-full flex flex-col gap-5">
      <div className="flex items-start gap-3">
        <div className="size-9 rounded-none border border-border bg-surface-2 flex items-center justify-center shrink-0">
          <PenLine className="size-4 text-text-1" aria-hidden="true" />
        </div>
        <div>
          <h3 className="text-lg font-heading font-bold text-text-1">
            Objective and written grading
          </h3>
          <p className="mt-1 text-sm text-text-2 leading-relaxed">
            Multiple-choice questions grade right away. Written answers receive partial credit and specific feedback on what was missed.
          </p>
        </div>
      </div>

      <div className="mt-auto rounded-none border border-border bg-surface-2 p-4 space-y-2.5">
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
        <div
          className="h-1.5 w-full rounded-none bg-surface-3 overflow-hidden border border-border"
          role="progressbar"
          aria-valuenow={score}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div
            className="h-full rounded-none bg-primary transition-all duration-300"
            style={{ width: `${score}%` }}
          />
        </div>
        <p className="text-xs text-text-3 leading-relaxed">
          Partial credit awarded. Missing: how oxygen reduction at Complex IV sustains proton pumping.
        </p>
      </div>
    </div>
  );
}

function TimerCard() {
  const [seconds, setSeconds] = useState(14 * 60 + 22);
  const [ticking, setTicking] = useState(false);

  // Static by default to avoid dual ticking noise; gently counts only when hovered/focused and motion allowed
  useEffect(() => {
    if (!ticking) return;
    const prefersReduced = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    if (prefersReduced) return;

    const id = window.setInterval(() => {
      setSeconds((s) => (s > 0 ? s - 1 : 14 * 60 + 22));
    }, 1000);
    return () => window.clearInterval(id);
  }, [ticking]);

  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;

  return (
    <div
      className="p-6 sm:p-7 h-full flex flex-col gap-5"
      onMouseEnter={() => setTicking(true)}
      onMouseLeave={() => setTicking(false)}
    >
      <div className="flex items-start gap-3">
        <div className="size-9 rounded-none border border-border bg-surface-2 flex items-center justify-center shrink-0">
          <Clock className="size-4 text-text-1" aria-hidden="true" />
        </div>
        <div>
          <h3 className="text-lg font-heading font-bold text-text-1">
            Timed sessions &amp; optional proctoring
          </h3>
          <p className="mt-1 text-sm text-text-2 leading-relaxed">
            Practice at real exam pace with automatic draft saving. Turn on optional browser-local proctoring when you want strict focus — zero webcam photos are uploaded.
          </p>
        </div>
      </div>

      <div className="mt-auto space-y-2.5">
        <div className="flex items-center justify-center rounded-none border border-border bg-surface-2 py-5">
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
        <div className="flex items-center gap-2 px-3 py-2 border border-border bg-surface-2 text-xs text-text-2">
          <Shield className="size-3.5 text-text-1 shrink-0" aria-hidden="true" />
          <span>Optional local-only proctoring · toggle on or off anytime</span>
        </div>
      </div>
    </div>
  );
}

type MasteryLevel = 'Weak' | 'Developing' | 'Mastered';

const MASTERY_TOPICS: { label: string; level: MasteryLevel; pct: number }[] = [
  { label: 'B-Tree indexing', level: 'Mastered', pct: 92 },
  { label: 'Contract consideration', level: 'Developing', pct: 61 },
  { label: 'Oxidative phosphorylation', level: 'Weak', pct: 34 },
  { label: 'Fiscal multipliers', level: 'Developing', pct: 55 },
];

function MasteryCard() {
  return (
    <div className="p-6 sm:p-7 h-full flex flex-col gap-5">
      <div className="flex items-start gap-3">
        <div className="size-9 rounded-none border border-border bg-surface-2 flex items-center justify-center shrink-0">
          <BarChart2 className="size-4 text-text-1" aria-hidden="true" />
        </div>
        <div>
          <h3 className="text-lg font-heading font-bold text-text-1">
            Topic mastery tracking
          </h3>
          <p className="mt-1 text-sm text-text-2 leading-relaxed">
            Track real accuracy across attempts so weak topics surface at the top of your revision queue.
          </p>
        </div>
      </div>

      {/* Strictly monochrome hierarchy: Weak gets highest visual urgency via dashed badge + icon + bold label */}
      <ul className="mt-auto space-y-3" aria-label="Topic mastery levels">
        {MASTERY_TOPICS.map((topic) => {
          const isWeak = topic.level === 'Weak';
          const isMastered = topic.level === 'Mastered';

          return (
            <li key={topic.label} className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className={`text-xs ${isWeak ? 'font-bold text-text-1' : 'font-medium text-text-1'}`}>
                  {topic.label}
                </span>
                {isWeak ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 border border-dashed border-text-1 bg-surface-2 font-mono text-[11px] font-bold uppercase tracking-wide text-text-1">
                    <AlertTriangle className="size-3" aria-hidden="true" />
                    <span>Weak · {topic.pct}%</span>
                  </span>
                ) : isMastered ? (
                  <span className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-text-1">
                    <CheckCircle2 className="size-3" aria-hidden="true" />
                    <span>Mastered · {topic.pct}%</span>
                  </span>
                ) : (
                  <span className="font-mono text-[11px] font-medium text-text-2">
                    Developing · {topic.pct}%
                  </span>
                )}
              </div>
              <div
                className={`h-1.5 w-full rounded-none bg-surface-3 overflow-hidden ${
                  isWeak ? 'border border-dashed border-text-1' : 'border border-border'
                }`}
                role="progressbar"
                aria-valuenow={topic.pct}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label={`${topic.label}: ${topic.pct}% (${topic.level})`}
              >
                <div
                  className={`h-full rounded-none transition-all duration-300 ${
                    isMastered
                      ? 'bg-primary'
                      : isWeak
                        ? 'bg-text-1'
                        : 'bg-text-2'
                  }`}
                  style={{ width: `${topic.pct}%` }}
                />
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export const BentoFeatureGrid: React.FC = () => {
  const sectionRef = useAnimeEntrance<HTMLDivElement>('[data-anime]', {
    translateY: 16,
    duration: 380,
    stagger: 45,
  });

  return (
    <section id="features" className="scroll-mt-20 py-24 sm:py-32 border-t border-border bg-base">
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

        {/* Genuine asymmetric 12-column bento grid (7/5 then 5/7) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <BentoPanel className="lg:col-span-7">
            <SyllabusCard />
          </BentoPanel>

          <BentoPanel className="lg:col-span-5">
            <GradingCard />
          </BentoPanel>

          <BentoPanel className="lg:col-span-5">
            <TimerCard />
          </BentoPanel>

          <BentoPanel className="lg:col-span-7">
            <MasteryCard />
          </BentoPanel>
        </div>
      </div>
    </section>
  );
};

export default BentoFeatureGrid;
