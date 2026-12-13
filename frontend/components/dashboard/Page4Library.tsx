import React, { useEffect, useState } from 'react';
import {
  Layers,
  RotateCw,
  Pin,
  Search,
  BrainCircuit,
  X
} from 'lucide-react';
import { Flashcard } from './types';
import {
  PinnedQuestion,
  loadPinnedQuestions,
  removePinnedQuestion,
  syncPinnedQuestionsFromServer,
} from '../../services/pinnedQuestions';

const INITIAL_CARDS: Flashcard[] = [
  {
    id: 'c1',
    front: 'What distinguishes Dynamic Programming from standard Divide and Conquer?',
    back: 'Dynamic Programming addresses overlapping subproblems and optimal substructure by memoizing or tabulating subproblem results to prevent redundant recalculation, whereas Divide and Conquer solves independent subproblems.',
    category: 'Algorithms',
    difficulty: 'Intermediate'
  },
  {
    id: 'c2',
    front: 'Explain the mechanism of Long-Term Potentiation (LTP) in synaptic plasticity.',
    back: 'LTP is the persistent strengthening of synapses based on recent patterns of activity. High-frequency stimulation causes glutamate release that activates NMDA receptors, allowing Ca2+ influx that triggers insertion of additional AMPA receptors into the postsynaptic membrane.',
    category: 'Neuroscience',
    difficulty: 'Advanced'
  },
  {
    id: 'c3',
    front: 'What is the Commerce Clause doctrine established in Wickard v. Filburn (1942)?',
    back: 'The aggregation doctrine: Even if an individual activity is local and non-commercial in isolation, Congress may regulate it under the Commerce Clause if the cumulative economic effect across all individuals exerts a substantial impact on interstate commerce.',
    category: 'Constitutional Law',
    difficulty: 'Advanced'
  },
  {
    id: 'c4',
    front: 'Define Opportunity Cost and its distinction from Sunk Cost.',
    back: 'Opportunity cost represents the forgone benefit of the next best alternative given up when making a choice. Sunk cost is an expense that has already occurred and cannot be recovered, which should rationally be ignored in prospective decision-making.',
    category: 'Economics',
    difficulty: 'Beginner'
  },
  {
    id: 'c5',
    front: 'How does the CAP theorem apply to distributed data stores?',
    back: 'Under a network partition (P), a distributed system can guarantee either Consistency (all nodes see the exact same data simultaneously) or Availability (every request receives a non-error response), but cannot guarantee both simultaneously.',
    category: 'Systems',
    difficulty: 'Intermediate'
  }
];

interface VaultCardProps {
  id: string;
  front: string;
  back: string;
  category: string;
  difficulty: string;
  sourceTitle?: string;
  isPinned?: boolean;
  onUnpin?: (id: string) => void;
}

const VaultCard: React.FC<VaultCardProps> = ({
  id,
  front,
  back,
  category,
  difficulty,
  sourceTitle,
  isPinned = false,
  onUnpin,
}) => {
  const [isFlipped, setIsFlipped] = useState(false);

  return (
    <article className="relative min-h-[220px] bg-surface-1 border border-border hover:border-foreground/50 transition-colors duration-200">
      <button
        type="button"
        onClick={() => setIsFlipped((previous) => !previous)}
        aria-label={isFlipped ? `Show question: ${front}` : `Show answer: ${front}`}
        className="group w-full min-h-[220px] p-5 text-left flex flex-col justify-between select-none focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-inset"
      >
        <div className={`flex items-center justify-between text-xs font-mono text-text-3 mb-2 ${isPinned ? 'pr-8' : ''}`}>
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
            {isPinned ? (sourceTitle ? `Source: ${sourceTitle}` : 'Pinned Question') : `Difficulty: ${difficulty}`}
          </span>
          <span className="text-text-2 group-hover:text-text-1 transition-colors text-right shrink-0">
            {isFlipped ? 'Show question' : 'Show answer'}
          </span>
        </div>
      </button>

      {isPinned && onUnpin && (
        <button
          type="button"
          onClick={() => onUnpin(id)}
          aria-label="Unpin question"
          title="Remove from Knowledge Vault"
          className="absolute top-3.5 right-3.5 z-10 inline-flex size-8 items-center justify-center rounded-none border border-transparent text-text-2 hover:border-border hover:bg-surface-2 hover:text-text-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring touch-manipulation"
        >
          <X className="size-3.5" aria-hidden="true" />
        </button>
      )}
    </article>
  );
};

interface Page4LibraryProps {
  userId?: string;
}

export const Page4Library: React.FC<Page4LibraryProps> = ({ userId }) => {
  const cards = INITIAL_CARDS;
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
    ...Array.from(new Set([
      ...cards.map((card) => card.category),
      ...pinnedQuestions.map((question) => question.topic),
    ])),
  ];

  const matchesFilter = (front: string, back: string, category: string) => {
    const matchesCat = selectedCategory === 'All' || category === selectedCategory;
    const matchesSearch =
      front.toLowerCase().includes(searchQuery.toLowerCase()) ||
      back.toLowerCase().includes(searchQuery.toLowerCase());
    return matchesCat && matchesSearch;
  };

  const filteredPinnedQuestions = pinnedQuestions.filter((question) => matchesFilter(question.question, question.answer, question.topic));
  const filteredCards = cards.filter((card) => matchesFilter(card.front, card.back, card.category));

  const handleUnpin = (id: string) => {
    setPinnedQuestions(removePinnedQuestion(id));
  };

  return (
    <div className="w-full max-w-5xl mx-auto flex flex-col gap-6 py-4 px-4 sm:px-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 p-5 bg-surface-1 border border-border">
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2 text-xs font-mono text-text-3 uppercase tracking-wider">
            <Layers className="size-3.5 text-text-1" />
            <span>Knowledge Vault</span>
          </div>
          <h2
            className="text-2xl sm:text-3xl font-medium tracking-tight text-text-1 font-serif"
            style={{ fontFamily: "'ITC Garamond Std', Georgia, serif" }}
          >
            Study Decks & Concepts
          </h2>
        </div>

        <div className="flex items-center gap-2 text-xs font-mono text-text-2 bg-surface-2 px-3 py-1.5 border border-border">
          <BrainCircuit className="size-4 text-text-1" />
          <span>{filteredPinnedQuestions.length + filteredCards.length} Cards</span>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        {/* Category Pills */}
        <div className="flex flex-wrap items-center gap-1.5">
          {categories.map(cat => (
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

        {/* Search */}
        <div className="relative min-w-[220px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-3.5 text-text-3" aria-hidden="true" />
          <input
            type="text"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            aria-label="Search concepts"
            placeholder="Search concepts…"
            className="h-9 w-full rounded-none pl-8 pr-3 bg-surface-1 border border-border text-xs text-text-1 placeholder:text-text-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>
      </div>

      {filteredPinnedQuestions.length > 0 && (
        <section className="flex flex-col gap-3" aria-labelledby="pinned-questions-heading">
          <div className="flex items-center justify-between border-b border-border pb-2">
            <h3 id="pinned-questions-heading" className="text-sm font-semibold text-text-1 flex items-center gap-2">
              <Pin className="size-3.5" aria-hidden="true" />
              Pinned Questions
            </h3>
            <span className="text-[11px] font-mono text-text-3">{filteredPinnedQuestions.length} saved</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filteredPinnedQuestions.map((question) => (
              <VaultCard
                key={question.id}
                id={question.id}
                front={question.question}
                back={question.answer}
                category={question.topic}
                difficulty="Pinned"
                sourceTitle={question.sourceTitle}
                isPinned
                onUnpin={handleUnpin}
              />
            ))}
          </div>
        </section>
      )}

      <section className="flex flex-col gap-3" aria-labelledby="concept-cards-heading">
        <div className="flex items-center justify-between border-b border-border pb-2">
          <h3 id="concept-cards-heading" className="text-sm font-semibold text-text-1">Concept Cards</h3>
          <span className="text-[11px] font-mono text-text-3">{filteredCards.length} available</span>
        </div>
        {filteredCards.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filteredCards.map((card) => (
              <VaultCard
                key={card.id}
                id={card.id}
                front={card.front}
                back={card.back}
                category={card.category}
                difficulty={card.difficulty}
              />
            ))}
          </div>
        ) : (
          <div className="border border-border bg-surface-1 p-8 text-center text-sm text-text-2">
            No concept cards match the current filter.
          </div>
        )}
      </section>
    </div>
  );
};

export default Page4Library;
