import { Evaluation, Question } from '../types';
import { getAuthToken } from './authToken';
import { apiUrl } from '../utils/apiBase';

const PINNED_QUESTIONS_STORAGE_KEY = 'somma_pinned_questions';
const PENDING_ANSWER_PLACEHOLDER = 'Answer will appear here once you submit this exam.';
let activePinAccountId: string | null = null;

export const setActivePinAccount = (accountId?: string | null): void => {
  const trimmed = typeof accountId === 'string' ? accountId.trim() : '';
  activePinAccountId = trimmed || null;
};

const getPinnedStorageKey = (): string =>
  activePinAccountId ? `${PINNED_QUESTIONS_STORAGE_KEY}::${activePinAccountId}` : PINNED_QUESTIONS_STORAGE_KEY;

export interface PinnedQuestion {
  id: string;
  question: string;
  answer: string;
  topic: string;
  options?: string[];
  sourceTitle?: string;
  pinnedAt: string;
}

const isPinnedQuestion = (value: unknown): value is PinnedQuestion => {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<PinnedQuestion>;
  return (
    typeof candidate.id === 'string' &&
    typeof candidate.question === 'string' &&
    typeof candidate.answer === 'string' &&
    typeof candidate.topic === 'string' &&
    typeof candidate.pinnedAt === 'string'
  );
};

export const getQuestionPinId = (question: Pick<Question, 'id' | 'question' | 'topic'>): string => {
  if (question.id) return `question:${question.id}`;

  let hash = 2166136261;
  const source = `${question.question}\u0000${question.topic || 'General'}`;
  for (let index = 0; index < source.length; index += 1) {
    hash ^= source.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }

  return `question:${(hash >>> 0).toString(16)}`;
};

export const loadPinnedQuestions = (): PinnedQuestion[] => {
  try {
    const saved = localStorage.getItem(getPinnedStorageKey());
    if (!saved) return [];

    const parsed: unknown = JSON.parse(saved);
    return Array.isArray(parsed) ? parsed.filter(isPinnedQuestion) : [];
  } catch {
    return [];
  }
};

const savePinnedQuestions = (questions: PinnedQuestion[]): void => {
  try {
    localStorage.setItem(getPinnedStorageKey(), JSON.stringify(questions));
  } catch {
    // Ignore storage errors so pinning never interrupts an exam.
  }
};

const pushPinToServer = (pin: PinnedQuestion): void => {
  void (async () => {
    const token = await getAuthToken().catch(() => null);
    if (!token) return;
    try {
      await fetch(apiUrl('/api/user/pins'), {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(pin),
      });
    } catch {
      // Non-blocking cloud sync; local copy remains intact
    }
  })();
};

const deletePinFromServer = (id: string): void => {
  void (async () => {
    const token = await getAuthToken().catch(() => null);
    if (!token) return;
    try {
      await fetch(apiUrl(`/api/user/pins/${encodeURIComponent(id)}`), {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
    } catch {
      // Non-blocking cloud sync
    }
  })();
};

/**
 * Fetch the authenticated user's pinned questions from the backend and merge
 * them with local account-scoped pins for cross-device Knowledge Vault sync.
 */
export const syncPinnedQuestionsFromServer = async (): Promise<PinnedQuestion[]> => {
  const local = loadPinnedQuestions();
  const token = await getAuthToken().catch(() => null);
  if (!token) return local;

  try {
    const response = await fetch(apiUrl('/api/user/pins'), {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) return local;

    const payload = await response.json();
    const remote: PinnedQuestion[] = Array.isArray(payload?.pins)
      ? payload.pins.filter(isPinnedQuestion)
      : [];

    const byId = new Map<string, PinnedQuestion>();
    for (const item of remote) byId.set(item.id, item);
    for (const item of local) {
      const existing = byId.get(item.id);
      if (!existing || (existing.answer === PENDING_ANSWER_PLACEHOLDER && item.answer !== PENDING_ANSWER_PLACEHOLDER)) {
        byId.set(item.id, item);
        pushPinToServer(item);
      }
    }

    const merged = [...byId.values()].sort(
      (a, b) => new Date(b.pinnedAt).getTime() - new Date(a.pinnedAt).getTime()
    );
    savePinnedQuestions(merged);
    return merged;
  } catch {
    return local;
  }
};

export const createPinnedQuestion = (
  question: Question,
  sourceTitle?: string,
  resolvedAnswer?: string
): PinnedQuestion => {
  const answerText = (resolvedAnswer || question.correctAnswer || '').trim();
  return {
    id: getQuestionPinId(question),
    question: question.question,
    answer: answerText || PENDING_ANSWER_PLACEHOLDER,
    topic: question.topic || 'General',
    options: question.options,
    sourceTitle,
    pinnedAt: new Date().toISOString(),
  };
};

export const isQuestionPinned = (question: Question): boolean => {
  const id = getQuestionPinId(question);
  return loadPinnedQuestions().some((item) => item.id === id);
};

export const togglePinnedQuestion = (
  question: Question,
  sourceTitle?: string,
  resolvedAnswer?: string
): boolean => {
  const current = loadPinnedQuestions();
  const id = getQuestionPinId(question);
  const alreadyPinned = current.some((item) => item.id === id);

  if (alreadyPinned) {
    savePinnedQuestions(current.filter((item) => item.id !== id));
    deletePinFromServer(id);
    return false;
  }

  const created = createPinnedQuestion(question, sourceTitle, resolvedAnswer);
  savePinnedQuestions([created, ...current]);
  pushPinToServer(created);
  return true;
};

const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const formatPinnedAnswer = (correctAnswer?: string, feedback?: string): string => {
  const correct = (correctAnswer || '').trim();
  const rawFeedback = (feedback || '').trim();

  if (correct && rawFeedback && rawFeedback !== 'Evaluation failed') {
    const cleanedFeedback = rawFeedback
      .replace(/^Correct!\s*/i, '')
      .replace(new RegExp(`^Incorrect\\.\\s*The correct answer is:\\s*${escapeRegExp(correct)}[\\s—–:-]*`, 'i'), '')
      .trim();

    if (cleanedFeedback && cleanedFeedback.toLowerCase() !== correct.toLowerCase()) {
      return `${correct} — ${cleanedFeedback}`;
    }
    return correct;
  }

  if (correct) return correct;
  if (rawFeedback && rawFeedback !== 'Evaluation failed') return rawFeedback;
  return '';
};

/**
 * Backfills real answers & explanations for any questions that were pinned
 * during a live exam (when answer keys are intentionally hidden from the client).
 */
export const syncPinnedQuestionAnswers = (
  questions: Question[],
  evaluations: Evaluation[]
): PinnedQuestion[] => {
  const current = loadPinnedQuestions();
  if (current.length === 0) return current;

  const answerByPinId = new Map<string, string>();
  questions.forEach((question, index) => {
    const evaluation = evaluations[index];
    const resolved = formatPinnedAnswer(
      question.correctAnswer || evaluation?.correctAnswer,
      evaluation?.feedback
    );

    if (resolved) {
      answerByPinId.set(getQuestionPinId(question), resolved);
    }
  });

  let updated = false;
  const changedItems: PinnedQuestion[] = [];
  const next = current.map((item) => {
    const resolved = answerByPinId.get(item.id);
    if (!resolved) return item;
    if (
      item.answer === PENDING_ANSWER_PLACEHOLDER ||
      item.answer === 'No answer available.' ||
      item.answer !== resolved
    ) {
      updated = true;
      const updatedItem = { ...item, answer: resolved };
      changedItems.push(updatedItem);
      return updatedItem;
    }
    return item;
  });

  if (updated) {
    savePinnedQuestions(next);
    changedItems.forEach((item) => pushPinToServer(item));
  }
  return next;
};

export const removePinnedQuestion = (id: string): PinnedQuestion[] => {
  const next = loadPinnedQuestions().filter((item) => item.id !== id);
  savePinnedQuestions(next);
  deletePinFromServer(id);
  return next;
};

export const restorePinnedQuestion = (
  item: PinnedQuestion,
  atIndex?: number
): PinnedQuestion[] => {
  const current = loadPinnedQuestions().filter((existing) => existing.id !== item.id);
  const insertAt =
    typeof atIndex === 'number' && atIndex >= 0 && atIndex <= current.length ? atIndex : 0;
  const next = [
    ...current.slice(0, insertAt),
    item,
    ...current.slice(insertAt),
  ];
  savePinnedQuestions(next);
  pushPinToServer(item);
  return next;
};
