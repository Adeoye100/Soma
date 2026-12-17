import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { FileText, Clock, CheckCircle, XCircle, ExternalLink, ArrowRight } from 'lucide-react';
import { DirectionalSlide, SlidingTabIndicator } from '@/components/ui/motion-primitives';

export type PreviewTabId = 'source' | 'session' | 'review';
type SubjectId = 'cs' | 'biology' | 'law';

interface Tab {
  id: PreviewTabId;
  label: string;
  shortLabel: string;
}

const TABS: Tab[] = [
  { id: 'source', label: 'Source material', shortLabel: 'Notes' },
  { id: 'session', label: 'Live session', shortLabel: 'Live exam' },
  { id: 'review', label: 'Graded review', shortLabel: 'Review' },
];

interface SampleSubject {
  id: SubjectId;
  label: string;
  course: string;
  subtitle: string;
  indexSummary: string;
  chunks: Array<{ index: string; title: string; body: string }>;
  question: string;
  options: Array<{ id: string; text: string; correct: boolean }>;
  correctRationale: string;
  sourcePage: string;
  writtenScore: string;
  writtenPct: number;
  studentAnswer: string;
  modelAnswer: string;
  sourceExcerptLabel: string;
  sourceExcerpt: string;
  references: Array<{ title: string; source: string; url: string }>;
}

const SUBJECTS: SampleSubject[] = [
  {
    id: 'cs',
    label: 'CS',
    course: 'SEN 203: Database Management Systems',
    subtitle: 'Normalization and Indexing',
    indexSummary: '127 concepts indexed from 48 pages',
    chunks: [
      {
        index: '01',
        title: 'Normalisation overview',
        body: 'Database normalisation organises columns and tables to minimise redundancy across First, Second, and Third Normal Form (1NF, 2NF, 3NF).',
      },
      {
        index: '02',
        title: 'B-Tree indexing',
        body: 'A B-Tree index stores keys in a balanced tree so lookups, insertions, and deletions all run in O(log n) time. PostgreSQL uses B-Trees for primary keys by default.',
      },
      {
        index: '03',
        title: 'Third Normal Form (3NF)',
        body: 'A relation is in 3NF if every non-key attribute is non-transitively dependent on the primary key, preventing update anomalies.',
      },
    ],
    question: 'What is the time complexity of a lookup on a B-Tree index with n leaf nodes?',
    options: [
      { id: 'a', text: 'O(1) constant time regardless of table size', correct: false },
      { id: 'b', text: 'O(log n) proportional to tree height', correct: true },
      { id: 'c', text: 'O(n) full sequential scan', correct: false },
      { id: 'd', text: 'O(n log n) same as sort complexity', correct: false },
    ],
    correctRationale:
      'A B-Tree stays height-balanced across writes, so each lookup descends at most O(log n) levels (SEN 203, p.12).',
    sourcePage: 'SEN 203, p.12',
    writtenScore: '0.85 / 1.0',
    writtenPct: 85,
    studentAnswer:
      'A B-Tree index enables O(log n) lookups by keeping keys sorted in a balanced tree. Each node stores pointers to child nodes, so search descends at most h levels.',
    modelAnswer:
      'A B-Tree index achieves O(log n) lookup complexity because height grows logarithmically with n. Missing from your answer: PostgreSQL uses B-Trees for primary key constraints by default.',
    sourceExcerptLabel: 'Source excerpt (page 12)',
    sourceExcerpt:
      '"A B-Tree index stores keys in a balanced tree so lookups, insertions, and deletions all run in O(log n) time. PostgreSQL uses B-Trees for primary key constraints by default."',
    references: [
      {
        title: 'PostgreSQL 17 Documentation: B-Tree Indexes',
        source: 'postgresql.org',
        url: 'https://www.postgresql.org/docs/current/btree.html',
      },
      {
        title: 'B-Tree Index Complexity and Balancing',
        source: 'wikipedia.org',
        url: 'https://en.wikipedia.org/wiki/B-tree',
      },
    ],
  },
  {
    id: 'biology',
    label: 'Biology',
    course: 'BIO 201: Cellular Respiration',
    subtitle: 'Oxidative Phosphorylation',
    indexSummary: '94 concepts indexed from 36 lecture slides',
    chunks: [
      {
        index: '01',
        title: 'Proton-motive force',
        body: 'Complexes I, III, and IV pump protons into the intermembrane space, building an electrochemical gradient across the inner mitochondrial membrane.',
      },
      {
        index: '02',
        title: 'ATP synthase coupling',
        body: 'Protons flow back into the mitochondrial matrix through ATP synthase, driving conformational changes that phosphorylate ADP to ATP.',
      },
      {
        index: '03',
        title: 'Terminal electron acceptor',
        body: 'Molecular oxygen accepts electrons at Complex IV and combines with protons to form water; without O2, the electron transport chain stalls.',
      },
    ],
    question: 'What role does molecular oxygen (O2) play at the end of the mitochondrial electron transport chain?',
    options: [
      { id: 'a', text: 'Directly phosphorylates ADP inside glycolysis', correct: false },
      { id: 'b', text: 'Acts as the terminal electron acceptor at Complex IV to form water', correct: true },
      { id: 'c', text: 'Pumps protons from the intermembrane space into the cytosol', correct: false },
      { id: 'd', text: 'Oxidises pyruvate directly into acetyl-CoA', correct: false },
    ],
    correctRationale:
      'Complex IV transfers electrons to O2, forming H2O and keeping electron flow active so proton pumping continues (BIO 201, slide 18).',
    sourcePage: 'BIO 201, slide 18',
    writtenScore: '0.90 / 1.0',
    writtenPct: 90,
    studentAnswer:
      'Oxygen accepts the final electrons at Complex IV and reacts with H+ to produce water, allowing the electron transport chain to keep pumping protons.',
    modelAnswer:
      'Molecular oxygen is the final electron acceptor at Complex IV, forming water. Missing from your answer: without O2, NADH and FADH2 cannot be re-oxidised and the citric acid cycle halts.',
    sourceExcerptLabel: 'Source excerpt (slide 18)',
    sourceExcerpt:
      '"Molecular oxygen accepts electrons at Complex IV and combines with protons to form water; without O2, the electron transport chain stalls."',
    references: [
      {
        title: 'Oxidative Phosphorylation Overview',
        source: 'ncbi.nlm.nih.gov',
        url: 'https://www.ncbi.nlm.nih.gov/books/NBK21208/',
      },
      {
        title: 'Electron Transport Chain Mechanisms',
        source: 'wikipedia.org',
        url: 'https://en.wikipedia.org/wiki/Electron_transport_chain',
      },
    ],
  },
  {
    id: 'law',
    label: 'Law',
    course: 'LAW 104: Contract Law',
    subtitle: 'Offer, Acceptance & Consideration',
    indexSummary: '82 case principles indexed from 29 pages',
    chunks: [
      {
        index: '01',
        title: 'Invitation to treat',
        body: 'Goods displayed on shop shelves or in catalogues generally constitute an invitation to treat rather than a binding offer (Pharmaceutical Society v Boots).',
      },
      {
        index: '02',
        title: 'Postal acceptance rule',
        body: 'Where post is a contemplated means of communication, acceptance takes effect when the letter is properly posted rather than when received (Adams v Lindsell).',
      },
      {
        index: '03',
        title: 'Past consideration',
        body: 'An act completed before a promise is made is generally not valid consideration unless performed at the promisor’s request with an implied understanding of payment.',
      },
    ],
    question: 'Under the postal rule in Adams v Lindsell, when does an acceptance sent by post take legal effect?',
    options: [
      { id: 'a', text: 'When the offeror reads the letter in full', correct: false },
      { id: 'b', text: 'At the moment the properly addressed letter is posted', correct: true },
      { id: 'c', text: 'Only after the offeror sends written confirmation', correct: false },
      { id: 'd', text: 'Twenty-four hours after delivery to the offeror’s office', correct: false },
    ],
    correctRationale:
      'Under Adams v Lindsell, acceptance is binding upon posting when post is a reasonable, contemplated method (LAW 104, p.9).',
    sourcePage: 'LAW 104, p.9',
    writtenScore: '0.80 / 1.0',
    writtenPct: 80,
    studentAnswer:
      'Under the postal rule, acceptance occurs when the offeree posts the letter, even if it arrives later, provided post was a reasonable way to reply.',
    modelAnswer:
      'Acceptance takes effect on posting when properly stamped and addressed and post is contemplated. Missing from your answer: the offeror can oust the postal rule by expressly requiring actual receipt.',
    sourceExcerptLabel: 'Source excerpt (page 9)',
    sourceExcerpt:
      '"Where post is a contemplated means of communication, acceptance takes effect when the letter is properly posted rather than when received (Adams v Lindsell)."',
    references: [
      {
        title: 'Posting Rule (Mailbox Rule) in Common Law',
        source: 'wikipedia.org',
        url: 'https://en.wikipedia.org/wiki/Posting_rule',
      },
      {
        title: 'Adams v Lindsell (1818) Case Summary',
        source: 'law.cornell.edu',
        url: 'https://www.law.cornell.edu/wex/mailbox_rule',
      },
    ],
  },
];

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
  });

  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!mq) return;
    const onChange = () => setReduced(mq.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  return reduced;
}

function DigitRoll({ value, padded = 2, reducedMotion = false }: { value: number; padded?: number; reducedMotion?: boolean }) {
  const str = value.toString().padStart(padded, '0');
  if (reducedMotion) {
    return (
      <span className="inline-flex font-mono tabular-nums" style={{ fontVariantNumeric: 'tabular-nums' }}>
        {str}
      </span>
    );
  }
  return (
    <span
      className="inline-flex font-mono tabular-nums"
      style={{ fontVariantNumeric: 'tabular-nums' }}
    >
      {str.split('').map((digit, i) => (
        <span key={i} className="relative overflow-hidden inline-block w-[0.6em]">
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.span
              key={digit}
              initial={{ y: '-100%', opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: '100%', opacity: 0 }}
              transition={{ duration: 0.15, ease: [0.22, 1, 0.36, 1] }}
              className="inline-block leading-none"
            >
              {digit}
            </motion.span>
          </AnimatePresence>
        </span>
      ))}
    </span>
  );
}

function SourceTab({ subject }: { subject: SampleSubject }) {
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 pb-2 border-b border-border">
        <FileText className="size-3.5 text-text-2 shrink-0" aria-hidden="true" />
        <span className="text-xs font-medium text-text-1">{subject.course}</span>
        <span className="ml-auto text-xs text-text-2">{subject.subtitle}</span>
      </div>
      {subject.chunks.map((chunk) => (
        <div
          key={chunk.index}
          className="rounded-none border border-border bg-surface-2 p-3"
        >
          <div className="flex items-start gap-2.5">
            <span className="font-mono text-[11px] text-text-3 font-semibold shrink-0 mt-0.5 w-6">
              {chunk.index}
            </span>
            <div>
              <p className="text-xs font-semibold text-text-1 mb-1">{chunk.title}</p>
              <p className="text-xs text-text-2 leading-relaxed">{chunk.body}</p>
            </div>
          </div>
        </div>
      ))}
      <p className="text-xs text-text-3 text-center pt-1">{subject.indexSummary}</p>
    </div>
  );
}

function SessionTab({
  subject,
  firstOptionRef,
  onOpenReview,
}: {
  subject: SampleSubject;
  firstOptionRef?: React.RefObject<HTMLButtonElement | null>;
  onOpenReview: () => void;
}) {
  const reducedMotion = usePrefersReducedMotion();
  const [secondsRemaining, setSecondsRemaining] = useState(14 * 60 + 22);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [focusedIndex, setFocusedIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [shakingId, setShakingId] = useState<string | null>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);

  // Reset answer state cleanly when switching disciplines
  useEffect(() => {
    setSelectedId(null);
    setRevealed(false);
    setShakingId(null);
    setFocusedIndex(0);
  }, [subject.id]);

  useEffect(() => {
    if (reducedMotion) return;
    const timer = window.setInterval(() => {
      setSecondsRemaining((prev) => (prev > 0 ? prev - 1 : 14 * 60 + 22));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [reducedMotion]);

  const mins = Math.floor(secondsRemaining / 60);
  const secs = secondsRemaining % 60;

  const selectedOption = subject.options.find((o) => o.id === selectedId) ?? null;
  const correctOption = subject.options.find((o) => o.correct) ?? subject.options[0];

  const handleSelect = (opt: (typeof subject.options)[number], idx: number) => {
    if (revealed) return;
    setSelectedId(opt.id);
    setFocusedIndex(idx);
    setRevealed(true);
    if (!opt.correct && !reducedMotion) {
      setShakingId(opt.id);
      setTimeout(() => setShakingId(null), 350);
    }
  };

  const handleOptionKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, idx: number) => {
    const count = subject.options.length;
    let nextIdx: number | null = null;
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
      nextIdx = (idx + 1) % count;
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
      nextIdx = (idx - 1 + count) % count;
    } else if (e.key === 'Home') {
      nextIdx = 0;
    } else if (e.key === 'End') {
      nextIdx = count - 1;
    }
    if (nextIdx !== null) {
      e.preventDefault();
      setFocusedIndex(nextIdx);
      optionRefs.current[nextIdx]?.focus();
    }
  };

  const handleReset = () => {
    setSelectedId(null);
    setRevealed(false);
    setFocusedIndex(0);
    optionRefs.current[0]?.focus();
  };

  return (
    <div className="space-y-3">
      {/* Timer + progress bar */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 text-xs text-text-2">
          <Clock className="size-3.5 shrink-0" aria-hidden="true" />
          <span>Question 7 of 20</span>
        </div>
        <div
          className="flex items-center gap-1 px-2 py-0.5 rounded-none bg-surface-2 border border-border text-xs font-semibold text-text-1"
          aria-label="Time remaining"
          aria-live="off"
        >
          <DigitRoll value={mins} reducedMotion={reducedMotion} />
          <span className="text-text-2">:</span>
          <DigitRoll value={secs} reducedMotion={reducedMotion} />
        </div>
      </div>

      <div className="h-1 w-full rounded-none bg-surface-3 overflow-hidden border border-border">
        <div
          className="h-full rounded-none bg-primary transition-all duration-300"
          style={{ width: '35%' }}
        />
      </div>

      {/* Question */}
      <div className="pt-1">
        <p className="text-xs font-semibold text-text-1 leading-snug mb-3">
          {subject.question}
        </p>
        <div
          className="space-y-2"
          role="radiogroup"
          aria-label="Multiple choice options"
        >
          {subject.options.map((opt, idx) => {
            const isSelected = selectedId === opt.id;
            const isCorrectReveal = revealed && opt.correct;
            const isWrongSelected = revealed && isSelected && !opt.correct;
            const isLockedOther = revealed && !isSelected && !opt.correct;
            const isShaking = shakingId === opt.id;

            // Strictly monochrome obsidian/parchment state differentiation via border style, weight, and icons
            let optionStyle =
              'border-border bg-surface-2 hover:border-primary/60 hover:bg-surface-3 cursor-pointer active:scale-[0.99]';
            if (isCorrectReveal) {
              optionStyle = 'border-2 border-primary bg-surface-3 text-text-1 cursor-default';
            } else if (isWrongSelected) {
              optionStyle = 'border border-dashed border-text-1 bg-surface-1 text-text-1 cursor-default';
            } else if (isLockedOther) {
              optionStyle = 'border-border bg-surface-2/60 text-text-2 opacity-65 cursor-default';
            }

            return (
              <motion.button
                key={opt.id}
                ref={(el) => {
                  optionRefs.current[idx] = el;
                  if (idx === 0 && firstOptionRef) {
                    (firstOptionRef as React.MutableRefObject<HTMLButtonElement | null>).current = el;
                  }
                }}
                type="button"
                role="radio"
                tabIndex={focusedIndex === idx ? 0 : -1}
                aria-checked={isSelected}
                aria-disabled={revealed}
                onClick={() => handleSelect(opt, idx)}
                onKeyDown={(e) => handleOptionKeyDown(e, idx)}
                animate={isShaking ? { x: [0, -5, 5, -3, 3, 0] } : { x: 0 }}
                transition={{ duration: 0.3 }}
                className={`w-full text-left rounded-none border px-3 py-2.5 text-xs transition-[background-color,border-color,transform] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-base ${optionStyle}`}
              >
                <div className="flex items-start gap-2.5">
                  <span className="font-mono text-[11px] text-text-3 uppercase font-semibold w-4 mt-0.5 shrink-0">
                    {opt.id}
                  </span>
                  <span className={`flex-1 ${isCorrectReveal ? 'font-semibold text-text-1' : 'text-text-1'}`}>
                    {opt.text}
                  </span>
                  {isCorrectReveal && (
                    <span className="inline-flex items-center gap-1 shrink-0 mt-0.5 px-1.5 py-0.5 bg-primary text-primary-foreground font-mono text-[10px] font-semibold uppercase tracking-wide">
                      <CheckCircle className="size-3" aria-label="Correct" />
                      <span>Correct</span>
                    </span>
                  )}
                  {isWrongSelected && (
                    <span className="inline-flex items-center gap-1 shrink-0 mt-0.5 px-1.5 py-0.5 border border-dashed border-text-1 text-text-1 font-mono text-[10px] font-semibold uppercase tracking-wide">
                      <XCircle className="size-3" aria-label="Incorrect" />
                      <span>Wrong</span>
                    </span>
                  )}
                </div>
              </motion.button>
            );
          })}
        </div>
      </div>

      {/* Accessible live grading feedback + recovery rationale */}
      <div aria-live="polite" aria-atomic="true">
        {revealed && selectedOption && (
          <div className="rounded-none border border-border bg-surface-2 p-3 space-y-2.5">
            <div className="flex items-start justify-between gap-2">
              <p className="text-xs font-semibold text-text-1">
                {selectedOption.correct
                  ? `Correct (${correctOption.id.toUpperCase()}).`
                  : `Incorrect. Correct answer: ${correctOption.id.toUpperCase()}.`}
              </p>
              <span className="font-mono text-[11px] text-text-3 shrink-0">
                {subject.sourcePage}
              </span>
            </div>
            <p className="text-xs text-text-2 leading-relaxed">
              {subject.correctRationale}
            </p>
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-border">
              <button
                type="button"
                onClick={onOpenReview}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-text-1 border border-border bg-surface-1 hover:bg-surface-3 hover:border-primary/60 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span>See graded review</span>
                <ArrowRight className="size-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={handleReset}
                className="inline-flex items-center px-3 py-2 text-xs font-medium text-text-2 hover:text-text-1 underline underline-offset-4 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Reset
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function ReviewTab({ subject }: { subject: SampleSubject }) {
  return (
    <div className="space-y-3">
      {/* Score header */}
      <div className="rounded-none border border-border bg-surface-2 p-3">
        <div className="flex items-center justify-between mb-2">
          <span className="text-xs font-semibold text-text-1">Written response score</span>
          <span className="font-mono text-sm font-bold text-text-1 tabular-nums">
            {subject.writtenScore}
          </span>
        </div>
        <div className="h-1.5 w-full rounded-none bg-surface-3 overflow-hidden border border-border">
          <div className="h-full rounded-none bg-primary" style={{ width: `${subject.writtenPct}%` }} />
        </div>
      </div>

      {/* Student answer */}
      <div className="rounded-none border border-border bg-surface-2 p-3 space-y-1.5">
        <p className="text-[11px] font-semibold text-text-3 uppercase tracking-wide">Your answer</p>
        <p className="text-xs text-text-1 leading-relaxed">{subject.studentAnswer}</p>
      </div>

      {/* Canonical answer */}
      <div className="rounded-none border border-primary/50 bg-surface-2 p-3 space-y-1.5">
        <p className="text-[11px] font-semibold text-text-2 uppercase tracking-wide">Model answer</p>
        <p className="text-xs text-text-1 leading-relaxed">{subject.modelAnswer}</p>
      </div>

      {/* Source excerpt */}
      <div className="rounded-none border border-border bg-surface-2 p-3 space-y-1.5">
        <p className="text-[11px] font-semibold text-text-3 uppercase tracking-wide">
          {subject.sourceExcerptLabel}
        </p>
        <blockquote className="text-xs text-text-2 leading-relaxed border-l border-primary pl-2.5">
          {subject.sourceExcerpt}
        </blockquote>
      </div>

      {/* Verified external references */}
      <div className="rounded-none border border-border bg-surface-2 p-3 space-y-2">
        <div className="flex items-center justify-between">
          <p className="text-[11px] font-semibold text-text-3 uppercase tracking-wide">
            Verified references
          </p>
          <span className="font-mono text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 border border-border bg-surface-1 text-text-1">
            Fact-checked
          </span>
        </div>
        <ul className="space-y-1.5">
          {subject.references.map((ref) => (
            <li key={ref.url}>
              <a
                href={ref.url}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-between gap-2 px-2.5 py-1.5 border border-border bg-surface-1 text-xs text-text-1 hover:border-primary hover:bg-surface-3 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="truncate font-medium">{ref.title}</span>
                <span className="inline-flex items-center gap-1 font-mono text-[11px] text-text-3 shrink-0">
                  <span>{ref.source}</span>
                  <ExternalLink className="size-3" aria-hidden="true" />
                </span>
              </a>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export interface InteractiveExamPreviewProps {
  activeTab?: PreviewTabId;
  onTabChange?: (tab: PreviewTabId) => void;
  firstOptionRef?: React.RefObject<HTMLButtonElement | null>;
}

export const InteractiveExamPreview: React.FC<InteractiveExamPreviewProps> = ({
  activeTab: controlledTab,
  onTabChange,
  firstOptionRef,
}) => {
  const [internalTab, setInternalTab] = useState<PreviewTabId>('session');
  const activeTab = controlledTab ?? internalTab;
  const [subjectId, setSubjectId] = useState<SubjectId>('cs');
  const [slideDirection, setSlideDirection] = useState<1 | -1>(1);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const subject = SUBJECTS.find((s) => s.id === subjectId) ?? SUBJECTS[0];

  const handleTabChange = (nextTab: PreviewTabId) => {
    if (nextTab === activeTab) return;
    const prevIdx = TABS.findIndex((t) => t.id === activeTab);
    const nextIdx = TABS.findIndex((t) => t.id === nextTab);
    setSlideDirection(nextIdx >= prevIdx ? 1 : -1);
    if (controlledTab === undefined) {
      setInternalTab(nextTab);
    }
    onTabChange?.(nextTab);
  };

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, idx: number) => {
    const count = TABS.length;
    let nextIdx: number | null = null;
    if (e.key === 'ArrowRight') {
      nextIdx = (idx + 1) % count;
    } else if (e.key === 'ArrowLeft') {
      nextIdx = (idx - 1 + count) % count;
    } else if (e.key === 'Home') {
      nextIdx = 0;
    } else if (e.key === 'End') {
      nextIdx = count - 1;
    }
    if (nextIdx !== null) {
      e.preventDefault();
      handleTabChange(TABS[nextIdx].id);
      tabRefs.current[nextIdx]?.focus();
    }
  };

  return (
    <div
      className="w-full max-w-md mx-auto rounded-none border border-border bg-surface-1"
      aria-label="Interactive product preview"
    >
      {/* Subject discipline switcher */}
      <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-border bg-base/60">
        <span className="font-mono text-[11px] uppercase tracking-wide text-text-3">
          Sample subject
        </span>
        <div className="inline-flex items-center gap-1" role="group" aria-label="Sample subject">
          {SUBJECTS.map((s) => {
            const selected = s.id === subjectId;
            return (
              <button
                key={s.id}
                type="button"
                aria-pressed={selected}
                onClick={() => setSubjectId(s.id)}
                className={`px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  selected
                    ? 'bg-primary text-primary-foreground border border-primary font-semibold'
                    : 'bg-surface-2 text-text-2 border border-border hover:text-text-1 hover:border-primary/50'
                }`}
              >
                {s.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Tab bar with shared spring sliding indicator and WAI-ARIA keyboard navigation */}
      <div
        className="relative flex border-b border-border bg-surface-2"
        role="tablist"
        aria-label="Preview tabs"
      >
        {TABS.map((tab, idx) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              ref={(el) => {
                tabRefs.current[idx] = el;
              }}
              type="button"
              role="tab"
              tabIndex={isActive ? 0 : -1}
              aria-selected={isActive}
              aria-controls={`tab-panel-${tab.id}`}
              aria-label={tab.label}
              id={`tab-${tab.id}`}
              onClick={() => handleTabChange(tab.id)}
              onKeyDown={(e) => handleTabKeyDown(e, idx)}
              className={`relative flex-1 py-2.5 px-2 text-xs font-medium whitespace-nowrap transition-[color,transform] duration-150 ease-ui active:scale-[0.98] focus-visible:outline-none focus-visible:ring-inset focus-visible:ring-2 focus-visible:ring-ring ${
                isActive
                  ? 'text-text-1 font-semibold'
                  : 'text-text-2 hover:text-text-1'
              }`}
            >
              {isActive && (
                <SlidingTabIndicator
                  layoutId="landing-preview-tab-indicator"
                  className="bg-surface-1 border-b-2 border-primary"
                />
              )}
              <span className="relative z-10 sm:hidden">{tab.shortLabel}</span>
              <span className="relative z-10 hidden sm:inline">{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Direction-aware sliding tab content */}
      <div className="p-4 overflow-hidden">
        <DirectionalSlide slideKey={`${subjectId}-${activeTab}`} direction={slideDirection} distance={20}>
          <div
            id={`tab-panel-${activeTab}`}
            role="tabpanel"
            aria-labelledby={`tab-${activeTab}`}
          >
            {activeTab === 'source' && <SourceTab subject={subject} />}
            {activeTab === 'session' && (
              <SessionTab
                subject={subject}
                firstOptionRef={firstOptionRef}
                onOpenReview={() => handleTabChange('review')}
              />
            )}
            {activeTab === 'review' && <ReviewTab subject={subject} />}
          </div>
        </DirectionalSlide>
      </div>
    </div>
  );
};

export default InteractiveExamPreview;
