import { TimeIntensity, type ExamConfig, type Question, type UserAnswer } from '../types';
import type { ProctoringSessionSummary } from '../services/proctorApi';

const ACTIVE_EXAM_KEY_PREFIX = 'soma_active_exam';
const ACTIVE_EXAM_SCHEMA_VERSION = 1;
// Preserve unfinished exam drafts for up to 24 hours across refreshes & mobile browser exits
export const ACTIVE_EXAM_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export const SECONDS_PER_QUESTION: Record<TimeIntensity, number> = {
  [TimeIntensity.RELAXED]: 180,
  [TimeIntensity.MODERATE]: 90,
  [TimeIntensity.CHALLENGING]: 45,
};

export function getExamDurationSeconds(intensity: TimeIntensity, questionCount: number): number {
  const perQuestion = SECONDS_PER_QUESTION[intensity] ?? 90;
  return Math.max(0, perQuestion * Math.max(0, questionCount));
}

export interface PersistedActiveExam {
  version: 1;
  userId: string;
  examSessionId: string;
  questions: Question[];
  config: ExamConfig;
  userAnswers: UserAnswer[];
  currentQuestionIndex: number;
  totalTimeSeconds: number;
  startedAt: number;
  endsAt: number;
  timeLeft: number;
  proctoringActive: boolean;
  proctoringSummary?: ProctoringSessionSummary;
  savedAt: number;
}

export function getActiveExamStorageKey(userId?: string | null): string {
  const normalized = typeof userId === 'string' ? userId.trim() : '';
  return normalized ? `${ACTIVE_EXAM_KEY_PREFIX}::${normalized}` : ACTIVE_EXAM_KEY_PREFIX;
}

function normalizeAnswers(raw: unknown, count: number): UserAnswer[] {
  const base = Array.isArray(raw) ? raw : [];
  return Array.from({ length: count }, (_, idx) => {
    const val = base[idx];
    return typeof val === 'string' ? val : '';
  });
}

function safeReadRaw(key: string): string | null {
  try {
    const fromLocal = localStorage.getItem(key);
    if (fromLocal) return fromLocal;
  } catch {
    // Ignore restricted localStorage contexts
  }

  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeWriteRaw(key: string, serialized: string): boolean {
  let wrote = false;
  try {
    localStorage.setItem(key, serialized);
    wrote = true;
  } catch {
    // Fall through to sessionStorage fallback
  }

  if (!wrote) {
    try {
      sessionStorage.setItem(key, serialized);
      wrote = true;
    } catch {
      return false;
    }
  } else {
    // Keep sessionStorage clean when localStorage succeeds
    try {
      sessionStorage.removeItem(key);
    } catch {
      // ignore
    }
  }

  return wrote;
}

function safeRemoveRaw(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // ignore
  }
  try {
    sessionStorage.removeItem(key);
  } catch {
    // ignore
  }
}

/**
 * Synchronously persist an in-progress exam draft for the given user.
 * Automatically retries without large base64 snapshot data if mobile storage quota is tight.
 */
export function saveActiveExam(draft: PersistedActiveExam): boolean {
  if (!draft || !draft.userId || !Array.isArray(draft.questions) || draft.questions.length === 0) {
    return false;
  }

  const key = getActiveExamStorageKey(draft.userId);
  const normalizedDraft: PersistedActiveExam = {
    ...draft,
    version: ACTIVE_EXAM_SCHEMA_VERSION,
    userAnswers: normalizeAnswers(draft.userAnswers, draft.questions.length),
    currentQuestionIndex: Math.max(
      0,
      Math.min(draft.questions.length - 1, Math.floor(draft.currentQuestionIndex || 0))
    ),
    timeLeft: Math.max(0, Math.floor(draft.timeLeft || 0)),
    savedAt: typeof draft.savedAt === 'number' ? draft.savedAt : Date.now(),
  };

  try {
    const serialized = JSON.stringify(normalizedDraft);
    if (safeWriteRaw(key, serialized)) {
      return true;
    }
  } catch {
    // Retry below without optional large snapshot payload
  }

  // Quota-safe retry: omit candidateSnapshotDataUrl so questions and answers are never lost
  const compactDraft: PersistedActiveExam = {
    ...normalizedDraft,
    config: {
      ...normalizedDraft.config,
      candidateSnapshotDataUrl: null,
    },
  };

  try {
    return safeWriteRaw(key, JSON.stringify(compactDraft));
  } catch {
    return false;
  }
}

/**
 * Load and validate a persisted in-progress exam for the given user.
 * Returns null and cleans up storage if missing, corrupted, or stale (> 24h).
 */
export function loadActiveExam(userId?: string | null, now = Date.now()): PersistedActiveExam | null {
  if (!userId || !userId.trim()) return null;

  const key = getActiveExamStorageKey(userId);
  const raw = safeReadRaw(key);
  if (!raw) return null;

  try {
    const parsed = JSON.parse(raw) as Partial<PersistedActiveExam>;
    if (
      !parsed ||
      parsed.version !== ACTIVE_EXAM_SCHEMA_VERSION ||
      parsed.userId !== userId ||
      !Array.isArray(parsed.questions) ||
      parsed.questions.length === 0 ||
      !parsed.config ||
      typeof parsed.config !== 'object'
    ) {
      safeRemoveRaw(key);
      return null;
    }

    const savedAt = typeof parsed.savedAt === 'number' && Number.isFinite(parsed.savedAt)
      ? parsed.savedAt
      : now;

    if (now - savedAt > ACTIVE_EXAM_MAX_AGE_MS) {
      safeRemoveRaw(key);
      return null;
    }

    const totalTimeSeconds =
      typeof parsed.totalTimeSeconds === 'number' && parsed.totalTimeSeconds > 0
        ? Math.floor(parsed.totalTimeSeconds)
        : parsed.questions.length * 90;

    const startedAt =
      typeof parsed.startedAt === 'number' && Number.isFinite(parsed.startedAt)
        ? parsed.startedAt
        : now;

    const endsAt =
      typeof parsed.endsAt === 'number' && Number.isFinite(parsed.endsAt)
        ? parsed.endsAt
        : startedAt + totalTimeSeconds * 1000;

    const remainingFromClock = Math.max(0, Math.ceil((endsAt - now) / 1000));
    const clampedIndex = Math.max(
      0,
      Math.min(parsed.questions.length - 1, Math.floor(Number(parsed.currentQuestionIndex) || 0))
    );

    return {
      version: ACTIVE_EXAM_SCHEMA_VERSION,
      userId,
      examSessionId:
        typeof parsed.examSessionId === 'string' && parsed.examSessionId.trim()
          ? parsed.examSessionId
          : parsed.questions[0]?.examId || `session-${startedAt}`,
      questions: parsed.questions,
      config: parsed.config,
      userAnswers: normalizeAnswers(parsed.userAnswers, parsed.questions.length),
      currentQuestionIndex: clampedIndex,
      totalTimeSeconds,
      startedAt,
      endsAt,
      timeLeft: remainingFromClock,
      proctoringActive: Boolean(parsed.proctoringActive ?? parsed.config.proctoringEnabled),
      proctoringSummary: parsed.proctoringSummary,
      savedAt,
    };
  } catch {
    safeRemoveRaw(key);
    return null;
  }
}

/**
 * Remove any persisted in-progress exam draft for the given user.
 */
export function clearActiveExam(userId?: string | null): void {
  if (!userId || !userId.trim()) return;
  safeRemoveRaw(getActiveExamStorageKey(userId));
}
