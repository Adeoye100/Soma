import React, { useCallback, useEffect, useState } from 'react';
import {
  Search,
  Globe,
  Play,
  Users,
  Clock,
  Layers,
  LoaderCircle,
  RefreshCw,
  AlertCircle,
} from 'lucide-react';
import { ExamConfig, Question } from '../../types';
import {
  listMarketplaceExams,
  MarketplaceExamCard,
  startMarketplaceExam,
} from '../../services/marketplaceApi';

interface Page5MarketplaceProps {
  onExamStart: (questions: Question[], config: ExamConfig) => void;
  onCreateNewExam?: () => void;
}

const TYPE_FILTERS = [
  { id: 'ALL', label: 'All formats' },
  { id: 'OBJECTIVE', label: 'Objective' },
  { id: 'TRUE_FALSE', label: 'True/False' },
  { id: 'SHORT_ANSWER', label: 'Short Answer' },
  { id: 'ESSAY', label: 'Essay' },
] as const;

function getCreatorInitials(name: string): string {
  const cleaned = (name || '').trim();
  if (!cleaned) return 'SS';
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return cleaned.slice(0, 2).toUpperCase();
}

export const Page5Marketplace: React.FC<Page5MarketplaceProps> = ({
  onExamStart,
  onCreateNewExam,
}) => {
  const [query, setQuery] = useState('');
  const [selectedType, setSelectedType] = useState<string>('ALL');
  const [selectedDifficulty, setSelectedDifficulty] = useState<string>('all');
  const [sortBy, setSortBy] = useState<'popular' | 'recent'>('popular');
  const [exams, setExams] = useState<MarketplaceExamCard[]>([]);
  const [total, setTotal] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [startingExamId, setStartingExamId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadExams = useCallback(async () => {
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const res = await listMarketplaceExams({
        q: query,
        type: selectedType,
        difficulty: selectedDifficulty,
        sort: sortBy,
        page: 1,
        limit: 24,
      });
      setExams(res.exams);
      setTotal(res.pagination.total);
    } catch (err: any) {
      setErrorMessage(err?.message || 'Could not load community exams right now.');
    } finally {
      setIsLoading(false);
    }
  }, [query, selectedType, selectedDifficulty, sortBy]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadExams();
    }, 180);
    return () => window.clearTimeout(timer);
  }, [loadExams]);

  const handleStartCommunityExam = async (examId: string) => {
    setStartingExamId(examId);
    setErrorMessage(null);
    try {
      const started = await startMarketplaceExam(examId);
      onExamStart(started.questions, started.config);
    } catch (err: any) {
      setErrorMessage(err?.message || 'Could not launch this exam right now.');
      setStartingExamId(null);
    }
  };

  return (
    <div className="w-full max-w-6xl mx-auto flex flex-col gap-6 pb-10">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-border pb-5">
        <div className="flex flex-col gap-1.5">
          <div className="inline-flex items-center gap-2 text-[11px] font-mono uppercase tracking-widest text-text-3">
            <Globe className="size-3.5" aria-hidden="true" />
            <span>Community Exam Marketplace · Zero AI Battery Cost</span>
          </div>
          <h1
            className="font-serif text-2xl sm:text-3xl font-medium tracking-tight text-text-1"
            style={{ fontFamily: "'ITC Garamond Std', Georgia, serif" }}
          >
            Practice exams shared by fellow students
          </h1>
          <p className="text-xs sm:text-sm text-text-2 max-w-2xl">
            Browse ready-made exams by course code or title. Taking a community exam uses zero AI generation battery and never exposes anyone&apos;s scores.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="inline-flex h-9 items-center px-3 border border-border bg-surface-1 text-xs font-mono text-text-2 tabular-nums">
            {total} {total === 1 ? 'exam' : 'exams'} available
          </span>
          <button
            type="button"
            onClick={() => void loadExams()}
            className="inline-flex size-9 items-center justify-center rounded-none border border-border bg-surface-1 text-text-2 hover:text-text-1 hover:bg-surface-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-label="Refresh marketplace"
            title="Refresh marketplace"
          >
            <RefreshCw className={`size-4 ${isLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Search & Filter Bar */}
      <div className="flex flex-col gap-3 border border-border bg-surface-1 p-4">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="relative md:col-span-6">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 size-4 text-text-3"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by course code (e.g. CSC 301), course title, or topic…"
              aria-label="Search community exams"
              className="w-full h-10 pl-9 pr-3 rounded-none border border-border bg-base text-sm text-text-1 placeholder:text-text-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>

          <div className="md:col-span-3">
            <select
              value={selectedDifficulty}
              onChange={(e) => setSelectedDifficulty(e.target.value)}
              aria-label="Filter by difficulty"
              className="w-full h-10 px-3 rounded-none border border-border bg-base text-xs font-mono text-text-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="all">All difficulties</option>
              <option value="easy">Beginner</option>
              <option value="medium">Intermediate</option>
              <option value="hard">Advanced</option>
            </select>
          </div>

          <div className="md:col-span-3">
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'popular' | 'recent')}
              aria-label="Sort community exams"
              className="w-full h-10 px-3 rounded-none border border-border bg-base text-xs font-mono text-text-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="popular">Most practiced</option>
              <option value="recent">Newest first</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          {TYPE_FILTERS.map((f) => {
            const active = selectedType === f.id;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => setSelectedType(f.id)}
                className={`h-8 px-3 rounded-none border text-xs font-mono transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  active
                    ? 'border-primary bg-primary text-primary-foreground font-semibold'
                    : 'border-border bg-base text-text-2 hover:text-text-1 hover:bg-surface-2'
                }`}
              >
                {f.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Error State */}
      {errorMessage && (
        <div
          role="alert"
          className="flex items-center gap-2.5 border border-border bg-surface-2 px-4 py-3 text-xs text-text-1"
        >
          <AlertCircle className="size-4 shrink-0" aria-hidden="true" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Catalog Grid */}
      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="h-52 border border-border bg-surface-1/70 animate-pulse p-4 flex flex-col justify-between"
            >
              <div className="space-y-2.5">
                <div className="h-4 w-20 bg-surface-3" />
                <div className="h-5 w-3/4 bg-surface-3" />
                <div className="h-3 w-full bg-surface-2" />
              </div>
              <div className="h-9 w-full bg-surface-3" />
            </div>
          ))}
        </div>
      ) : exams.length === 0 ? (
        <div className="border border-border bg-surface-1 p-10 text-center flex flex-col items-center gap-3">
          <Globe className="size-8 text-text-3" aria-hidden="true" />
          <h2 className="text-base font-semibold text-text-1">
            {query ? `No community exams matched "${query}"` : 'No community exams published yet'}
          </h2>
          <p className="text-xs text-text-2 max-w-md">
            When students generate exams on the free tier, their exam papers (never scores or private files) appear here so coursemates can practice without using AI battery.
          </p>
          {onCreateNewExam && (
            <button
              type="button"
              onClick={onCreateNewExam}
              className="mt-1 inline-flex h-9 items-center gap-2 rounded-none border border-primary bg-primary px-4 text-xs font-semibold text-primary-foreground hover:bg-primary/90 transition-colors"
            >
              <span>Create first exam in Studio</span>
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4" data-testid="marketplace-grid">
          {exams.map((exam) => {
            const creatorInitials = getCreatorInitials(exam.creatorDisplayName);
            const isStarting = startingExamId === exam.id;
            const attemptsLabel =
              exam.attemptCount === 1 ? '1 student' : `${exam.attemptCount} students`;
            return (
              <article
                key={exam.id}
                data-testid={`marketplace-card-${exam.id}`}
                className="flex flex-col justify-between gap-4 border border-border bg-surface-1 p-5 transition-[border-color] duration-150 hover:border-foreground/50"
              >
                <div className="flex flex-col gap-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      {exam.courseCode && (
                        <span className="inline-flex items-center px-2 py-0.5 border border-primary bg-primary text-primary-foreground text-[10px] font-mono font-semibold uppercase tracking-wider shrink-0">
                          {exam.courseCode}
                        </span>
                      )}
                      <span className="inline-flex items-center px-2 py-0.5 border border-border bg-surface-2 text-text-2 text-[10px] font-mono uppercase tracking-wider truncate">
                        {exam.type.replace('_', ' ')}
                      </span>
                    </div>
                    <span className="text-[10px] font-mono uppercase tracking-wider text-text-3 shrink-0">
                      {exam.difficulty}
                    </span>
                  </div>

                  <h2 className="text-[15px] font-semibold text-text-1 leading-snug line-clamp-2 min-h-[2.6rem]">
                    {exam.courseTitle}
                  </h2>

                  {exam.topics.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {exam.topics.slice(0, 3).map((topic, idx) => (
                        <span
                          key={`${exam.id}-t-${idx}`}
                          className="text-[10px] font-mono text-text-2 border border-border bg-base px-1.5 py-0.5 truncate max-w-[140px]"
                        >
                          {topic}
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono text-text-2 tabular-nums">
                    <span className="inline-flex items-center gap-1.5">
                      <Layers className="size-3 text-text-3" aria-hidden="true" />
                      <span>{exam.numQuestions} Qs</span>
                    </span>
                    {exam.timeLimit && (
                      <span className="inline-flex items-center gap-1.5">
                        <Clock className="size-3 text-text-3" aria-hidden="true" />
                        <span>{exam.timeLimit}m</span>
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1.5">
                      <Users className="size-3 text-text-3" aria-hidden="true" />
                      <span>{attemptsLabel}</span>
                    </span>
                  </div>
                </div>

                <div className="flex flex-col gap-3 pt-3.5 border-t border-border">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        aria-hidden="true"
                        className="inline-flex size-6 items-center justify-center border border-border bg-surface-2 text-[10px] font-mono font-semibold text-text-1 shrink-0"
                      >
                        {creatorInitials}
                      </span>
                      <span className="text-xs text-text-2 truncate">
                        by <strong className="text-text-1 font-medium">{exam.creatorDisplayName}</strong>
                      </span>
                    </div>
                    <span className="inline-flex items-center px-1.5 py-0.5 border border-border bg-base text-[10px] font-mono uppercase tracking-wider text-text-2 shrink-0">
                      0 Battery
                    </span>
                  </div>

                  <button
                    type="button"
                    disabled={startingExamId !== null}
                    onClick={() => void handleStartCommunityExam(exam.id)}
                    className="w-full inline-flex h-9 items-center justify-center gap-2 rounded-none border border-primary bg-primary px-3 text-xs font-semibold text-primary-foreground hover:bg-primary/90 transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {isStarting ? (
                      <>
                        <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" />
                        <span>Loading exam…</span>
                      </>
                    ) : (
                      <>
                        <Play className="size-3.5" aria-hidden="true" />
                        <span>Take Exam</span>
                      </>
                    )}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default Page5Marketplace;
