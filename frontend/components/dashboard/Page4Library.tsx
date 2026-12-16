import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Layers,
  RotateCw,
  Pin,
  Search,
  BrainCircuit,
  X,
  ArrowUpDown
} from 'lucide-react';
import {
  PinnedQuestion,
  loadPinnedQuestions,
  removePinnedQuestion,
  restorePinnedQuestion,
  syncPinnedQuestionsFromServer,
} from '../../services/pinnedQuestions';
import {
  LAYOUT_SPRING,
  SlidingTabIndicator,
  SpotlightCard,
  UI_EASE_OUT,
  UndoToast,
  UndoToastItem,
} from '@/components/ui/motion-primitives';

type VaultSortKey = 'newest' | 'topic' | 'question';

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
    <motion.article
      layout
      initial={{ opacity: 0, scale: 0.96 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.95 }}
      transition={LAYOUT_SPRING}
      className="relative"
    >
      <SpotlightCard className="min-h-[220px] bg-surface-1 border border-border hover:border-foreground/50 transition-[border-color] duration-200">
        <button
          type="button"
          onClick={() => setIsFlipped((previous) => !previous)}
          aria-expanded={isFlipped}
          aria-label={isFlipped ? `Show question: ${front}` : `Show answer: ${front}`}
          className="group w-full min-h-[220px] p-5 text-left flex flex-col justify-between select-none transition-transform duration-150 ease-ui active:scale-[0.99] motion-reduce:transform-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        >
          <div className="flex items-center justify-between text-xs font-mono text-text-3 mb-2 pr-8">
            <span className="uppercase text-[10px] px-1.5 py-0.5 bg-surface-2 border border-border text-text-2">
              {category}
            </span>
            <span className="flex items-center gap-1 text-[11px] text-text-2">
              <RotateCw
                className={`size-3 transition-transform duration-250 ease-ui ${isFlipped ? 'rotate-180' : ''}`}
                aria-hidden="true"
              />
              {isFlipped ? 'Answer' : 'Prompt'}
            </span>
          </div>

          <div className="my-auto py-2">
            <motion.p
              key={isFlipped ? 'back' : 'front'}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.16, ease: UI_EASE_OUT }}
              className={
                isFlipped
                  ? 'text-xs sm:text-sm text-text-2 leading-relaxed break-words'
                  : 'text-sm sm:text-base font-semibold text-text-1 leading-relaxed break-words'
              }
            >
              {isFlipped ? back : front}
            </motion.p>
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
          className="absolute top-3.5 right-3.5 z-10 inline-flex size-8 items-center justify-center rounded-none border border-transparent text-text-2 hover:border-border hover:bg-surface-2 hover:text-text-1 transition-[color,background-color,border-color,transform] duration-150 ease-ui active:scale-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring touch-manipulation"
        >
          <X className="size-3.5" aria-hidden="true" />
        </button>
      </SpotlightCard>
    </motion.article>
  );
};

interface Page4LibraryProps {
  userId?: string;
}

export const Page4Library: React.FC<Page4LibraryProps> = ({ userId }) => {
  const [pinnedQuestions, setPinnedQuestions] = useState<PinnedQuestion[]>(() => loadPinnedQuestions());
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [sortBy, setSortBy] = useState<VaultSortKey>('newest');
  const [searchQuery, setSearchQuery] = useState('');
  const [undoToast, setUndoToast] = useState<UndoToastItem | null>(null);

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

  const filteredPinnedQuestions = useMemo(() => {
    const query = searchQuery.toLowerCase();
    const matched = pinnedQuestions.filter((question) => {
      const matchesCat = selectedCategory === 'All' || question.topic === selectedCategory;
      const matchesSearch =
        !query ||
        question.question.toLowerCase().includes(query) ||
        question.answer.toLowerCase().includes(query) ||
        question.topic.toLowerCase().includes(query);
      return matchesCat && matchesSearch;
    });

    return [...matched].sort((a, b) => {
      if (sortBy === 'topic') return a.topic.localeCompare(b.topic) || a.question.localeCompare(b.question);
      if (sortBy === 'question') return a.question.localeCompare(b.question);
      return new Date(b.pinnedAt).getTime() - new Date(a.pinnedAt).getTime();
    });
  }, [pinnedQuestions, selectedCategory, searchQuery, sortBy]);

  const handleUnpin = (id: string) => {
    const removedIndex = pinnedQuestions.findIndex((q) => q.id === id);
    const removedItem = removedIndex >= 0 ? pinnedQuestions[removedIndex] : null;
    const updated = removePinnedQuestion(id);
    setPinnedQuestions(updated);
    if (selectedCategory !== 'All' && !updated.some((q) => q.topic === selectedCategory)) {
      setSelectedCategory('All');
    }
    if (removedItem) {
      setUndoToast({
        id: `unpin-${removedItem.id}-${Date.now()}`,
        message: 'Removed card from Knowledge Vault',
        actionLabel: 'Undo',
        durationMs: 5000,
        onUndo: () => {
          const restored = restorePinnedQuestion(removedItem, removedIndex);
          setPinnedQuestions(restored);
        },
      });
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

      {/* Filter, Sort, and Search Bar (shown when saved items exist) */}
      {pinnedQuestions.length > 0 && (
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {categories.map((cat) => {
              const isSelected = selectedCategory === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  aria-pressed={isSelected}
                  className={`relative inline-flex h-8 items-center rounded-none border px-3 text-xs font-medium transition-[color,border-color,transform] duration-150 ease-ui active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring touch-manipulation ${
                    isSelected
                      ? 'text-primary-foreground border-primary font-semibold'
                      : 'bg-surface-1 text-text-2 border-border hover:border-foreground/40 hover:text-text-1'
                  }`}
                >
                  {isSelected && <SlidingTabIndicator layoutId="vault-category-pill" />}
                  <span className="relative z-10">{cat}</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            <div className="inline-flex h-9 items-center gap-1.5 border border-border bg-surface-1 px-2.5 text-xs text-text-2 shrink-0">
              <ArrowUpDown className="size-3.5 text-text-3" aria-hidden="true" />
              <select
                aria-label="Sort pinned questions"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as VaultSortKey)}
                className="bg-transparent text-xs text-text-1 focus:outline-none"
              >
                <option value="newest">Newest</option>
                <option value="topic">Topic A–Z</option>
                <option value="question">Question A–Z</option>
              </select>
            </div>

            <div className="relative min-w-[200px] flex-1 sm:flex-none">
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
            <AnimatePresence initial={false}>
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
            </AnimatePresence>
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

      <UndoToast item={undoToast} onDismiss={() => setUndoToast(null)} />
    </div>
  );
};

export default Page4Library;
