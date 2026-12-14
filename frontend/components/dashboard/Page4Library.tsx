import React, { useEffect, useState } from 'react';
import {
  Layers,
  RotateCw,
  Pin,
  Search,
  BrainCircuit,
  X
} from 'lucide-react';
import {
  PinnedQuestion,
  loadPinnedQuestions,
  removePinnedQuestion,
  syncPinnedQuestionsFromServer,
} from '../../services/pinnedQuestions';

interface VaultCardProps {
  id: string;
  front: string;
  back: string;
  category: string;
  sourceTitle?: string;
  onUnpin: (id: string) => void;
}

const VaultCard: React.FC<VaultCardProps> = ({
  id,
  front,
  back,
  category,
  sourceTitle,
  onUnpin,
}) => {
  const [isFlipped, setIsFlipped] = useState(false);

  return (
    <article className="relative min-h-[220px] bg-surface-1 border border-border hover:border-foreground/50 transition-colors duration-200">
      <button
        type="button"
        onClick={() => setIsFlipped((previous) => !previous)}
        aria-label={isFlipped ? `Show question: ${front}` : `Show answer: ${front}`}
        className="group w-full min-h-[220px] p-5 text-left flex flex-col justify-between select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      >
        <div className="flex items-center justify-between text-xs font-mono text-text-3 mb-2 pr-8">
          <span className="uppercase text-[10px] px-1.5 py-0.5 bg-surface-2 border border-border text-text-2">
            {category}
          </span>
          <span className="flex items-center gap-1 text-[11px] text-text-2">
            <RotateCw className="size-3 group-hover:rotate-180 transition-transform duration-300" aria-hidden="true" />
            {isFlipped ? 'Answer' : 'Prompt'}
          </span>
        </div>

        <div className="my-auto py-2">
          {!isFlipped ? (
            <p className="text-sm sm:text-base font-semibold text-text-1 leading-relaxed break-words">{front}</p>
          ) : (
            <p className="text-xs sm:text-sm text-text-2 leading-relaxed break-words">{back}</p>
          )}
        </div>

        <div className="flex items-center justify-between text-[11px] font-mono text-text-3 pt-3 border-t border-border/50 gap-3">
          <span className="truncate">
            {sourceTitle ? `Source: ${sourceTitle}` : 'Pinned Question'}
          </span>
          <span className="text-text-2 group-hover:text-text-1 transition-colors text-right shrink-0">
            {isFlipped ? 'Show question' : 'Show answer'}
          </span>
        </div>
      </button>

      <button
        type="button"
        onClick={() => onUnpin(id)}
        aria-label="Unpin question"
        title="Remove from Knowledge Vault"
        className="absolute top-3.5 right-3.5 z-10 inline-flex size-8 items-center justify-center rounded-none border border-transparent text-text-2 hover:border-border hover:bg-surface-2 hover:text-text-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring touch-manipulation"
      >
        <X className="size-3.5" aria-hidden="true" />
      </button>
    </article>
  );
};

interface Page4LibraryProps {
  userId?: string;
}

export const Page4Library: React.FC<Page4LibraryProps> = ({ userId }) => {
  const [pinnedQuestions, setPinnedQuestions] = useState<PinnedQuestion[]>(() => loadPinnedQuestions());
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    let active = true;
    setPinnedQuestions(loadPinnedQuestions());
    void syncPinnedQuestionsFromServer().then((synced) => {
      if (active) setPinnedQuestions(synced);
    });
    return () => {
      active = false;
    };
  }, [userId]);

  const categories = [
    'All',
    ...Array.from(new Set(pinnedQuestions.map((question) => question.topic))),
  ];

  const filteredPinnedQuestions = pinnedQuestions.filter((question) => {
    const matchesCat = selectedCategory === 'All' || question.topic === selectedCategory;
    const query = searchQuery.toLowerCase();
    const matchesSearch =
      !query ||
      question.question.toLowerCase().includes(query) ||
      question.answer.toLowerCase().includes(query) ||
      question.topic.toLowerCase().includes(query);
    return matchesCat && matchesSearch;
  });

  const handleUnpin = (id: string) => {
    const updated = removePinnedQuestion(id);
    setPinnedQuestions(updated);
    if (selectedCategory !== 'All' && !updated.some((q) => q.topic === selectedCategory)) {
      setSelectedCategory('All');
    }
  };

  return (
    <div className="w-full max-w-5xl mx-auto flex flex-col gap-6 py-4 px-4 sm:px-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 p-5 bg-surface-1 border border-border">
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2 text-xs font-mono text-text-3 uppercase tracking-wider">
            <Layers className="size-3.5 text-text-1" aria-hidden="true" />
            <span>Knowledge Vault</span>
          </div>
          <h2
            className="text-2xl sm:text-3xl font-medium tracking-tight text-text-1 font-serif"
            style={{ fontFamily: "'ITC Garamond Std', Georgia, serif" }}
          >
            Pinned Questions
          </h2>
        </div>

        <div className="flex items-center gap-2 h-9 text-xs font-mono tabular-nums text-text-2 bg-surface-2 px-3 border border-border">
          <BrainCircuit className="size-4 text-text-1" aria-hidden="true" />
          <span>{filteredPinnedQuestions.length} {filteredPinnedQuestions.length === 1 ? 'Card' : 'Cards'}</span>
        </div>
      </div>

      {/* Filter and Search Bar (shown when saved items exist) */}
      {pinnedQuestions.length > 0 && (
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                aria-pressed={selectedCategory === cat}
                className={`inline-flex h-8 items-center rounded-none border px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring touch-manipulation ${
                  selectedCategory === cat
                    ? 'bg-primary text-primary-foreground border-primary font-semibold'
                    : 'bg-surface-1 text-text-2 border-border hover:border-foreground/40 hover:text-text-1'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          <div className="relative min-w-[220px]">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-3.5 text-text-3" aria-hidden="true" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              aria-label="Search pinned questions"
              placeholder="Search pinned questions…"
              className="h-9 w-full rounded-none pl-8 pr-3 bg-surface-1 border border-border text-xs text-text-1 placeholder:text-text-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>
        </div>
      )}

      <section className="flex flex-col gap-3" aria-labelledby="pinned-questions-heading">
        <div className="flex items-center justify-between border-b border-border pb-2">
          <h3 id="pinned-questions-heading" className="text-sm font-semibold text-text-1 flex items-center gap-2">
            <Pin className="size-3.5" aria-hidden="true" />
            <span>Saved Cards</span>
          </h3>
          <span className="text-[11px] font-mono tabular-nums text-text-3">{filteredPinnedQuestions.length} saved</span>
        </div>

        {filteredPinnedQuestions.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filteredPinnedQuestions.map((question) => (
              <VaultCard
                key={question.id}
                id={question.id}
                front={question.question}
                back={question.answer}
                category={question.topic}
                sourceTitle={question.sourceTitle}
                onUnpin={handleUnpin}
              />
            ))}
          </div>
        ) : (
          <div className="border border-border bg-surface-1 p-10 text-center flex flex-col items-center justify-center gap-2">
            <Pin className="size-6 text-text-3" aria-hidden="true" />
            <p className="text-sm font-medium text-text-1">
              {pinnedQuestions.length === 0 ? 'No pinned questions yet' : 'No cards match your filter'}
            </p>
            <p className="text-xs text-text-2 max-w-sm">
              {pinnedQuestions.length === 0
                ? 'Pin any question during an exam or on the results screen to review it here as a flashcard.'
                : 'Clear your search or switch topics to see your saved cards.'}
            </p>
          </div>
        )}
      </section>
    </div>
  );
};

export default Page4Library;
