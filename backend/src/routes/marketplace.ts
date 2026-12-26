import { Router, Request, Response } from 'express';
import { asyncHandler } from '@/middleware/errorHandler';
import { AuthenticatedRequest } from '@/middleware/auth';
import { clampPagination } from '@/middleware/requestValidator';
import { getClerkExamStore } from '@/routes/exam';
import { ExamRow } from '@/seams/soma-store';
import { formatCreatorDisplayName } from '@/services/accountAbuseService';
import { resolveClerkUserProfile } from '@/services/clerkAuthVerifier';
import { logger } from '@/shared/utils/logger';

const router = Router();

interface MarketplaceCacheEntry {
  payload: unknown;
  expiresAt: number;
}

const MARKETPLACE_CACHE_TTL_MS = 30_000;
const catalogCache = new Map<string, MarketplaceCacheEntry>();

export function invalidateMarketplaceCache(): void {
  catalogCache.clear();
}

export interface PublicMarketplaceExamCard {
  id: string;
  title: string;
  courseCode: string | null;
  courseTitle: string;
  description: string | null;
  type: ExamRow['type'];
  difficulty: ExamRow['difficulty'];
  numQuestions: number;
  timeLimit: number | null;
  topics: string[];
  creatorDisplayName: string;
  creatorAvatarSeed: string;
  attemptCount: number;
  createdAt: string;
}

function needsCreatorResolution(displayName?: string | null): boolean {
  const cleaned = (displayName || '').trim().toLowerCase();
  return !cleaned || cleaned === 'somma student' || cleaned === 'soma student';
}

/**
 * Resolve missing creator display names (e.g. legacy exams created before migration 013)
 * using cached Clerk Backend API lookups. Only returns a privacy-safe name/username —
 * NEVER exposes user_id, email, or scores.
 */
async function resolveCreatorNamesForRows(rows: ExamRow[]): Promise<Map<string, string>> {
  const resolved = new Map<string, string>();
  const uniqueIds = Array.from(
    new Set(
      rows
        .filter((r) => needsCreatorResolution(r.creator_display_name) && Boolean(r.user_id))
        .map((r) => r.user_id)
    )
  ).slice(0, 24);

  if (uniqueIds.length === 0) return resolved;

  await Promise.all(
    uniqueIds.map(async (uid) => {
      try {
        const profile = await resolveClerkUserProfile(uid);
        if (profile) {
          const formatted = formatCreatorDisplayName(
            profile.full_name,
            profile.email,
            profile.username
          );
          if (formatted && !needsCreatorResolution(formatted)) {
            resolved.set(uid, formatted);
          }
        }
      } catch {
        // Best effort — fall back cleanly
      }
    })
  );

  return resolved;
}

function derivePublicCourseTitle(row: ExamRow): string {
  const raw = (row.course_title || row.title || '').trim();
  const isGeneric =
    !raw ||
    /^material review assessment$/i.test(raw) ||
    /^comprehensive material review$/i.test(raw) ||
    /^[a-z0-9]\s+exam$/i.test(raw);

  if (!isGeneric) return raw;

  const usableTopics = (Array.isArray(row.topics) ? row.topics : [])
    .map((t) => String(t || '').trim())
    .filter((t) => t.length >= 3 && !/^comprehensive material review$/i.test(t));

  if (usableTopics.length > 0) {
    return usableTopics.slice(0, 2).join(' · ').slice(0, 120);
  }

  if (row.course_code) {
    return `${row.course_code} Practice Exam`;
  }

  return raw || 'Practice Exam';
}

/**
 * Strip all private fields (user_id, email, scores, raw notes, answer keys)
 * before returning an exam card to the Community Exam Marketplace.
 */
function toPublicExamCard(
  row: ExamRow,
  resolvedCreatorNames?: Map<string, string>
): PublicMarketplaceExamCard {
  const storedName = (row.creator_display_name || '').trim();
  const hydratedName = row.user_id ? resolvedCreatorNames?.get(row.user_id) : undefined;
  const displayName =
    (!needsCreatorResolution(storedName) ? storedName : '') ||
    hydratedName ||
    storedName ||
    formatCreatorDisplayName(null, null);
  const courseTitle = derivePublicCourseTitle(row);
  const cleanTopics = (Array.isArray(row.topics) ? row.topics : [])
    .map((t) => String(t || '').trim())
    .filter((t) => t.length > 0 && !/^comprehensive material review$/i.test(t))
    .slice(0, 8);
  return {
    id: row.id,
    title: courseTitle,
    courseCode: row.course_code ?? null,
    courseTitle,
    description: row.description ?? null,
    type: row.type,
    difficulty: row.difficulty,
    numQuestions: row.num_questions,
    timeLimit: typeof row.time_limit === 'number' ? row.time_limit : null,
    topics: cleanTopics,
    creatorDisplayName: displayName,
    creatorAvatarSeed: row.creator_avatar_seed || displayName,
    attemptCount: typeof row.attempt_count === 'number' && row.attempt_count > 0 ? row.attempt_count : 1,
    createdAt: row.created_at,
  };
}

/**
 * @route   GET /api/marketplace/exams
 * @desc    Browse/search public Community Exam Marketplace (zero scores, zero answer keys, 30s cached)
 * @access  Private (authenticated learners)
 */
router.get(
  '/exams',
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 120) : '';
    const type = typeof req.query.type === 'string' ? req.query.type.trim().toUpperCase() : 'ALL';
    const difficulty = typeof req.query.difficulty === 'string' ? req.query.difficulty.trim().toLowerCase() : 'all';
    const sort: 'recent' | 'popular' = req.query.sort === 'popular' ? 'popular' : 'recent';
    const { page, limit } = clampPagination(req.query.page, req.query.limit ?? 20);

    const cacheKey = `${q.toLowerCase()}|${type}|${difficulty}|${sort}|${page}|${limit}`;
    const cached = catalogCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      res.setHeader('X-Marketplace-Cache', 'HIT');
      return res.status(200).json(cached.payload);
    }

    const store = getClerkExamStore();
    if (!store.listPublicExams) {
      return res.status(200).json({
        success: true,
        exams: [],
        pagination: { page, limit, total: 0, totalPages: 0 },
      });
    }

    const result = await store.listPublicExams({
      q,
      type,
      difficulty,
      sort,
      page,
      limit,
    });

    const resolvedCreatorNames = await resolveCreatorNamesForRows(result.data);
    const payload = {
      success: true,
      exams: result.data.map((row) => toPublicExamCard(row, resolvedCreatorNames)),
      pagination: {
        page,
        limit,
        total: result.total,
        totalPages: Math.ceil(result.total / limit),
      },
    };

    if (catalogCache.size > 200) {
      catalogCache.clear();
    }
    catalogCache.set(cacheKey, {
      payload,
      expiresAt: Date.now() + MARKETPLACE_CACHE_TTL_MS,
    });

    res.setHeader('X-Marketplace-Cache', 'MISS');
    return res.status(200).json(payload);
  })
);

/**
 * @route   GET /api/marketplace/suggestions
 * @desc    Quick pre-generation lookup for matching public course exams (top 3)
 * @access  Private
 */
router.get(
  '/suggestions',
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
    if (q.length < 2) {
      return res.status(200).json({ success: true, suggestions: [] });
    }

    const store = getClerkExamStore();
    if (!store.listPublicExams) {
      return res.status(200).json({ success: true, suggestions: [] });
    }

    const result = await store.listPublicExams({
      q,
      sort: 'popular',
      page: 1,
      limit: 3,
    });

    const resolvedCreatorNames = await resolveCreatorNamesForRows(result.data);
    return res.status(200).json({
      success: true,
      suggestions: result.data.map((row) => toPublicExamCard(row, resolvedCreatorNames)),
    });
  })
);

/**
 * @route   POST /api/marketplace/exams/:id/start
 * @desc    Launch a Community Marketplace exam directly with 0 AI tokens and 0 battery consumed
 * @access  Private
 */
router.post(
  '/exams/:id/start',
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const examId = String(req.params.id || '').trim();
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ error: 'Sign in required', message: 'Please sign in to continue.' });
    }
    if (!examId) {
      return res.status(400).json({ error: 'Invalid exam', message: 'Exam ID is required.' });
    }

    const store = getClerkExamStore();
    if (!store.getPublicExam || !store.getPublicQuestions) {
      return res.status(404).json({ error: 'Exam not found', message: 'That community exam is unavailable.' });
    }

    const publicExam = await store.getPublicExam(examId);
    if (!publicExam || publicExam.is_public !== true) {
      return res.status(404).json({
        error: 'Exam not found',
        message: 'That exam is either private or no longer available in the Exam Marketplace.',
      });
    }

    const questions = await store.getPublicQuestions(examId);
    if (!questions || questions.length === 0) {
      return res.status(404).json({
        error: 'Exam unavailable',
        message: 'This community exam has no questions attached.',
      });
    }

    // Record an authorized in-progress Marketplace session for this taker so ExamOrchestrator.evaluate
    // allows zero-AI grading strictly for users who explicitly started this public exam (preserves H-01).
    try {
      const existingActive = await store.getActiveSession(examId, userId);
      if (!existingActive) {
        await store.createSession({
          exam_id: examId,
          user_id: userId,
          status: 'in_progress',
          started_at: new Date().toISOString(),
          total_questions: questions.length,
        });
      }
    } catch (err: any) {
      logger.warn('[marketplace/start] Could not persist in-progress session', { error: err?.message });
    }

    // Increment public practice counter (best effort, never blocks exam launch)
    let updatedAttemptCount = publicExam.attempt_count ?? 1;
    if (store.incrementPublicExamAttempts) {
      try {
        const incremented = await store.incrementPublicExamAttempts(examId);
        if (incremented > 0) updatedAttemptCount = incremented;
      } catch (err: any) {
        logger.debug('[marketplace/start] Could not increment attempt counter', { error: err?.message });
      }
    }

    invalidateMarketplaceCache();

    const resolvedCreatorNames = await resolveCreatorNamesForRows([publicExam]);

    // H-01 invariant: strictly strip correct_answer, explanation, and references before the exam starts
    return res.status(200).json({
      success: true,
      zeroBatteryUsed: true,
      exam: {
        ...toPublicExamCard({ ...publicExam, attempt_count: updatedAttemptCount }, resolvedCreatorNames),
      },
      questions: questions.map((q, idx) => ({
        id: q.id,
        examId: publicExam.id,
        question: q.question_text,
        questionType: q.question_type,
        options: Array.isArray(q.options) ? q.options : [],
        difficulty: q.difficulty || publicExam.difficulty,
        topic: q.topic ?? 'General',
        orderIndex: typeof q.order_index === 'number' ? q.order_index : idx,
        points: typeof q.points === 'number' && q.points > 0 ? q.points : 10,
      })),
    });
  })
);

export default router;
