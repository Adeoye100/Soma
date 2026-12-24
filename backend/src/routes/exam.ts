/**
 * exam.ts — thin HTTP dispatcher for the exam domain.
 *
 * Responsibilities: validate, extract userId, call one ExamOrchestrator
 * method, shape the HTTP response. Nothing else.
 *
 * Security rules enforced here (D3 fix):
 *  - Every route requires authMiddleware.
 *  - Every makeOrchestrator() call forwards the user's JWT so the Supabase
 *    client is user-scoped and RLS enforces ownership at the DB layer.
 *  - Ownership for mutations (delete, submit) is also asserted inside
 *    ExamOrchestrator before any write (C1 fix).
 */
import { Router, Request, Response } from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { body, query } from 'express-validator';
import { asyncHandler } from '@/middleware/errorHandler';
import { authMiddleware, AuthenticatedRequest } from '@/middleware/auth';
import {
  checkValidationResult,
  clampPagination,
  examValidation,
  paginationValidation,
} from '@/middleware/requestValidator';
import { examGenerationValidation, answerSubmissionValidation } from '@/middleware/requestValidation';
import { aiGenerationThrottler } from '@/middleware/requestThrottling';
import { ExamOrchestrator } from '@/modules/exam-orchestrator';
import { SupabaseStoreAdapter } from '@/adapters/store/supabase.adapter';
import { ClerkSupabaseStoreAdapter } from '@/adapters/store/clerk-supabase.adapter';
import { InMemoryStoreAdapter } from '@/adapters/store/in-memory.adapter';
import { isClerkTokenCandidate } from '@/services/clerkAuthVerifier';
import {
  dailyExamLimitService,
  STANDARD_MAX_MATERIALS,
  ADMIN_MAX_MATERIALS,
} from '@/services/dailyExamLimitService';
import {
  accountAbuseService,
  formatCreatorDisplayName,
  hashDeviceToken,
  isDisposableEmail,
  normalizeCourseCode,
} from '@/services/accountAbuseService';
import { invalidateMarketplaceCache } from '@/routes/marketplace';
import { walletService } from '@/services/walletService';
import { generateExam, evaluateAnswer } from '@/services/geminiService';
import { createClient } from '@supabase/supabase-js';
import { config } from '@/config';
import { logger } from '@/shared/utils/logger';

// Shared store for Clerk-authenticated sessions whose RS256 JWTs and
// string user IDs (`user_...`) are not compatible with Supabase PostgREST RLS/UUID columns.
// Persists exams & answer keys to disk outside Jest tests so dev server restarts never wipe
// an in-progress exam's answer keys.
class PersistentClerkExamStore extends InMemoryStoreAdapter {
  private readonly storePath: string;
  private readonly persistEnabled: boolean;

  constructor(storePath: string, persistEnabled: boolean) {
    super();
    this.storePath = storePath;
    this.persistEnabled = persistEnabled;
    if (this.persistEnabled) {
      this.hydrate();
    }
  }

  private hydrate(): void {
    try {
      if (!fs.existsSync(this.storePath)) return;
      const raw = fs.readFileSync(this.storePath, 'utf8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed?.exams)) {
        for (const [id, row] of parsed.exams) this.exams.set(id, row);
      }
      if (Array.isArray(parsed?.questions)) {
        for (const [id, row] of parsed.questions) this.questions.set(id, row);
      }
      if (Array.isArray(parsed?.results)) {
        for (const [id, row] of parsed.results) this.results.set(id, row);
      }
    } catch (err: any) {
      logger.warn('[exam] Could not hydrate Clerk exam store from disk', { error: err?.message });
    }
  }

  private flush(): void {
    if (!this.persistEnabled) return;
    try {
      fs.mkdirSync(path.dirname(this.storePath), { recursive: true });
      const payload = {
        exams: [...this.exams.entries()].slice(-100),
        questions: [...this.questions.entries()].slice(-2000),
        results: [...this.results.entries()].slice(-200),
      };
      fs.writeFileSync(this.storePath, JSON.stringify(payload), 'utf8');
    } catch (err: any) {
      logger.warn('[exam] Could not persist Clerk exam store to disk', { error: err?.message });
    }
  }

  override async createExam(data: Parameters<InMemoryStoreAdapter['createExam']>[0]) {
    const row = await super.createExam(data);
    if (this.persistEnabled) {
      this.exams.delete(row.id);
      const uniqueRow = { ...row, id: `clerk-${crypto.randomUUID()}` };
      this.exams.set(uniqueRow.id, uniqueRow);
      this.flush();
      return uniqueRow;
    }
    return row;
  }

  override async insertQuestions(rows: Parameters<InMemoryStoreAdapter['insertQuestions']>[0]) {
    const inserted = await super.insertQuestions(rows);
    if (this.persistEnabled) {
      const uniqueRows = inserted.map((row) => {
        this.questions.delete(row.id);
        const uniqueRow = { ...row, id: `clerk-q-${crypto.randomUUID()}` };
        this.questions.set(uniqueRow.id, uniqueRow);
        return uniqueRow;
      });
      this.flush();
      return uniqueRows;
    }
    return inserted;
  }

  override async saveResult(data: Parameters<InMemoryStoreAdapter['saveResult']>[0]) {
    const saved = await super.saveResult(data);
    if (this.persistEnabled) {
      this.results.delete(saved.id);
      const uniqueSaved = { ...saved, id: `clerk-r-${crypto.randomUUID()}` };
      this.results.set(uniqueSaved.id, uniqueSaved);
      this.flush();
      return uniqueSaved;
    }
    return saved;
  }

  override async deleteExam(id: string, userId: string) {
    await super.deleteExam(id, userId);
    this.flush();
  }
}

const clerkFallbackStore = new PersistentClerkExamStore(
  path.resolve(process.cwd(), 'logs', 'clerk-exam-store.json'),
  process.env.NODE_ENV === 'development'
);

let clerkPostgresStore: ClerkSupabaseStoreAdapter | null = null;
export function getClerkExamStore() {
  const isTest = process.env.NODE_ENV === 'test';
  const isDev = process.env.NODE_ENV === 'development';
  const serviceKey = config.supabaseServiceKey || config.supabaseAnonKey;

  if (!isTest && config.supabaseUrl && serviceKey) {
    if (!clerkPostgresStore) {
      const adminClient = createClient(config.supabaseUrl, serviceKey, {
        auth: { autoRefreshToken: false, persistSession: false },
        global: { headers: { 'X-Client-Info': 'soma-clerk-exam-store' } },
      });
      // In production, persist strictly to Postgres (no ephemeral container disk fallback).
      clerkPostgresStore = new ClerkSupabaseStoreAdapter(
        adminClient,
        isDev ? clerkFallbackStore : undefined
      );
    }
    return clerkPostgresStore;
  }

  return clerkFallbackStore;
}

// ── Composition root helper ───────────────────────────────────────────────────
// Clerk tokens use the Clerk Postgres adapter (with dev/test fallback); Supabase tokens
// forward the user JWT so the Supabase client remains user-scoped and RLS-safe.

function makeOrchestrator(authToken: string): ExamOrchestrator {
  if (isClerkTokenCandidate(authToken)) {
    return new ExamOrchestrator(
      getClerkExamStore(),
      generateExam,
      evaluateAnswer as any
    );
  }

  const client = createClient(config.supabaseUrl, config.supabaseAnonKey, {
    global: { headers: { Authorization: `Bearer ${authToken}` } },
    auth: { autoRefreshToken: false, persistSession: false },
  });
  return new ExamOrchestrator(
    new SupabaseStoreAdapter(client),
    generateExam,
    evaluateAnswer as any
  );
}

const MAX_MATERIALS_PER_EXAM = STANDARD_MAX_MATERIALS;

// Extract the Bearer token from a request - returns null and sends 401 if missing.
function requireToken(req: Request, res: Response): string | null {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) {
    logger.warn('[exam] Missing or malformed Bearer token', {
      method: req.method,
      path: req.originalUrl || req.path,
      ip: req.ip,
    });
    res.status(401).json({ error: 'Sign in required', message: 'Please sign in to continue.' });
    return null;
  }
  return authHeader.slice(7);
}

// ── Router ────────────────────────────────────────────────────────────────────

const router = Router();

// ── GET /api/exam/quota ───────────────────────────────────────────────────────

router.get(
  '/quota',
  authMiddleware,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const userId = req.user!.id;
    const email = req.user?.email;
    const role = req.user?.role;
    const [quota, tier] = await Promise.all([
      dailyExamLimitService.getQuotaStatusAsync(userId, email, new Date(), role),
      walletService.getTierState(userId),
    ]);

    const mergedQuota = {
      ...quota,
      maxMaterials: quota.isUnlimited ? null : tier.maxMaterials,
      maxFileSizeMb: quota.isUnlimited ? Math.max(quota.maxFileSizeMb, tier.maxFileSizeMb) : tier.maxFileSizeMb,
      activeTier: tier.activeTier,
      tierCodename: tier.codename,
      bonusExamsRemaining: tier.bonusExamsRemaining,
      privateExamsEnabled: quota.isUnlimited || tier.privateExamsEnabled,
    };

    res.setHeader('X-Daily-Exam-Limit', mergedQuota.isUnlimited ? 'unlimited' : String(mergedQuota.limit));
    res.setHeader('X-Daily-Exam-Remaining', mergedQuota.isUnlimited ? 'unlimited' : String(mergedQuota.remaining));
    res.setHeader('X-Daily-Exam-Unlimited', String(mergedQuota.isUnlimited));

    return res.status(200).json({
      success: true,
      quota: mergedQuota,
      tier,
    });
  })
);

// ── POST /api/exam/generate ───────────────────────────────────────────────────

router.post(
  '/generate',
  authMiddleware,
  [
    body('documentId').optional().isUUID().withMessage('Invalid document ID'),
    body('questionCount').optional().isInt({ min: 1, max: 50 }).withMessage('Question count must be 1-50'),
    body('difficulty').optional().isIn(['easy', 'medium', 'hard']).withMessage('Invalid difficulty'),
  ],
  checkValidationResult,
  aiGenerationThrottler,
  examGenerationValidation,
  examValidation.createExam,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const token = requireToken(req, res);
    if (!token) return;
    const userId = req.user!.id;
    const userEmail = req.user?.email;
    const userRole = req.user?.role;
    const isExempt = dailyExamLimitService.isExemptUser(req.user);
    const tierState = await walletService.getTierState(userId);
    const effectiveMaxMaterials = isExempt ? ADMIN_MAX_MATERIALS : tierState.maxMaterials;
    const {
      title,
      courseCode: rawCourseCode,
      isPrivate: rawIsPrivate,
      topics,
      subject,
      description,
      type,
      difficulty,
      numQuestions,
      timeLimit,
      materials,
    } = req.body;

    const requestedPrivate = rawIsPrivate === true;
    if (requestedPrivate && !isExempt && !tierState.privateExamsEnabled) {
      return res.status(403).json({
        error: 'Private exams require Pro (Metro) or Max (Astro)',
        code: 'PRIVATE_EXAM_REQUIRES_PRO',
        message: 'Private Examination Sessions unlock starting on Pro (Metro). Top up your Somma Wallet to create private exams.',
      });
    }

    // Layer 1B: Block disposable / burner email providers from minting free AI exams
    if (!isExempt && tierState.bonusExamsRemaining <= 0 && isDisposableEmail(userEmail)) {
      logger.warn('[exam/generate] Blocked disposable email account', { userId, email: userEmail });
      return res.status(403).json({
        error: 'Temporary email not supported',
        code: 'DISPOSABLE_EMAIL_BLOCKED',
        message: 'Please sign in with a permanent email address to generate AI exams, or practice for free in the Exam Marketplace.',
      });
    }

    // Optional Layer 3: Enforce verified phone number when REQUIRE_PHONE_VERIFICATION=true
    if (!isExempt && tierState.bonusExamsRemaining <= 0 && accountAbuseService.isPhoneVerificationRequired()) {
      const phoneVerified = await accountAbuseService.hasVerifiedPhone(userId);
      if (!phoneVerified) {
        return res.status(403).json({
          error: 'Phone verification required',
          code: 'PHONE_VERIFICATION_REQUIRED',
          message: 'Verify your phone number to unlock AI exam generation, or practice for free in the Exam Marketplace.',
        });
      }
    }

    if (Array.isArray(materials) && materials.length > effectiveMaxMaterials) {
      logger.warn('[exam/generate] Material count exceeded limit', {
        userId,
        count: materials.length,
        limit: effectiveMaxMaterials,
        isExempt,
      });
      return res.status(400).json({
        error: 'Too many study materials',
        code: 'MAX_MATERIALS_EXCEEDED',
        message: `You can attach up to ${effectiveMaxMaterials} study materials at a time on your current tier.`,
      });
    }

    // Paid battery path (Solla/Metro/Astro): consumes prepaid battery and drops back to Free on final exam
    const paidBatteryReservation =
      !isExempt && tierState.bonusExamsRemaining > 0
        ? await walletService.reserveTierBatterySlot(userId)
        : null;

    let deviceReservation: Awaited<ReturnType<typeof accountAbuseService.reserveDeviceQuotaAsync>> | null = null;
    let quotaReservation: Awaited<ReturnType<typeof dailyExamLimitService.reserveQuotaSlotAsync>> | null = null;

    if (!paidBatteryReservation?.consumed) {
      // Layer 2: Per-device starter generation pool (stops multi-account farming on one phone/laptop)
      const rawDeviceToken =
        typeof req.headers['x-somma-device'] === 'string' ? req.headers['x-somma-device'] : null;
      const deviceHash = hashDeviceToken(rawDeviceToken);
      deviceReservation = await accountAbuseService.reserveDeviceQuotaAsync(
        deviceHash,
        userId,
        isExempt
      );

      if (!deviceReservation.allowed) {
        logger.warn('[exam/generate] Per-device starter exam limit reached', {
          userId,
          used: deviceReservation.used,
          limit: deviceReservation.limit,
        });
        return res.status(429).json({
          error: 'Free starter exams exhausted on this device',
          code: 'DEVICE_STARTER_LIMIT_REACHED',
          message: 'This device has already used its free AI exam generations. Top up a battery pack in your Wallet or continue practicing for free in the Exam Marketplace.',
          marketplaceRecommended: true,
        });
      }

      // Atomically check and reserve one lifetime free starter exam slot (3 total per canonical email)
      quotaReservation = await dailyExamLimitService.reserveQuotaSlotAsync(userId, userEmail, new Date(), userRole);
      res.setHeader('X-Daily-Exam-Limit', quotaReservation.status.isUnlimited ? 'unlimited' : String(quotaReservation.status.limit));
      res.setHeader('X-Daily-Exam-Remaining', quotaReservation.status.isUnlimited ? 'unlimited' : String(quotaReservation.status.remaining));
      res.setHeader('X-Daily-Exam-Unlimited', String(quotaReservation.status.isUnlimited));

      if (!quotaReservation.allowed) {
        deviceReservation.rollback();
        logger.warn('[exam/generate] Lifetime starter exam limit reached', { userId, email: userEmail, used: quotaReservation.status.used });
        return res.status(429).json({
          error: 'Starter AI exam limit reached',
          code: 'DAILY_EXAM_LIMIT_REACHED',
          message: `You have used all ${quotaReservation.status.limit} free starter AI exams. Top up a battery pack (Solla, Metro, or Astro) or practice for free in the Community Exam Marketplace.`,
          marketplaceRecommended: true,
          quota: quotaReservation.status,
        });
      }
    }

    const firstMaterialName = Array.isArray(materials) ? materials[0]?.name : undefined;
    const resolvedCourseCode =
      normalizeCourseCode(rawCourseCode) ||
      normalizeCourseCode(title) ||
      normalizeCourseCode(subject) ||
      normalizeCourseCode(firstMaterialName);
    const creatorDisplayName = formatCreatorDisplayName(
      (req.user as any)?.full_name || (req.user as any)?.username,
      userEmail
    );
    const isPublicExam = !requestedPrivate;

    try {
      const output = await makeOrchestrator(token).generate({
        userId,
        title,
        topics,
        subject,
        description,
        type,
        difficulty,
        numQuestions,
        timeLimit,
        materials,
        isPublic: isPublicExam,
        courseCode: resolvedCourseCode,
        courseTitle: (title || subject || topics || 'Practice Exam').toString().trim().slice(0, 120),
        creatorDisplayName,
        creatorAvatarSeed: creatorDisplayName,
      });

      if (isPublicExam) {
        invalidateMarketplaceCache();
      }

      return res.status(201).json({
        message: 'Exam generated successfully',
        quota: quotaReservation?.status,
        tier: paidBatteryReservation ? paidBatteryReservation.tierAfter : tierState,
        droppedToFree: Boolean(paidBatteryReservation?.droppedToFree),
        sharedToMarketplace: isPublicExam,
        exam: {
          id: output.exam.id, title: output.exam.title, description: output.exam.description,
          courseCode: resolvedCourseCode,
          isPrivate: requestedPrivate,
          type: output.exam.type, difficulty: output.exam.difficulty,
          numQuestions: output.exam.num_questions, timeLimit: output.exam.time_limit,
          createdAt: output.exam.created_at,
        },
        questions: output.questions.map(q => ({
          id: q.id, question: q.question_text, questionType: q.question_type,
          options: q.options, difficulty: q.difficulty, topic: q.topic ?? null,
          orderIndex: q.order_index, points: q.points,
        })),
      });
    } catch (error: any) {
      quotaReservation?.rollback();
      deviceReservation?.rollback();
      if (paidBatteryReservation?.consumed) {
        await paidBatteryReservation.rollback();
      }
      logger.error('[exam/generate]', { message: error?.message, stack: error?.stack });
      const isTooShort = typeof error?.message === 'string' && error.message.includes('No questions');
      return res.status(500).json({
        error: 'Could not create exam',
        message: isTooShort
          ? 'We could not build enough questions from that material. Try adding more study notes or fewer questions.'
          : 'We could not create your exam right now. Wait a moment and try again.',
      });
    }
  })
);

// ── POST /api/exam/submit ─────────────────────────────────────────────────────

router.post(
  '/submit',
  authMiddleware,
  body('examId').isUUID().withMessage('Valid exam ID is required'),
  body('answers').isArray({ min: 1 }).withMessage('At least one answer is required'),
  body('answers.*.questionId').isUUID().withMessage('Valid question ID is required'),
  body('answers.*.selectedOption').notEmpty().withMessage('Selected option is required'),
  checkValidationResult,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const token = requireToken(req, res);
    if (!token) return;
    const userId = req.user!.id;
    const { examId, answers } = req.body;
    try {
      const result = await makeOrchestrator(token).submit({ examId, answers, userId });
      return res.json({ message: 'Exam submitted successfully', result });
    } catch (error: any) {
      logger.error('[exam/submit]', { message: error?.message, stack: error?.stack });
      const isUnauthorized = typeof error?.message === 'string' && error.message.includes('Unauthorized');
      return res.status(isUnauthorized ? 403 : 500).json({
        error: 'Exam submission failed',
        message: isUnauthorized
          ? 'You do not have permission to submit this exam.'
          : 'Unable to submit your exam right now. Please try again.',
      });
    }
  })
);

// ── POST /api/exam/evaluate ───────────────────────────────────────────────────

router.post(
  '/evaluate',
  authMiddleware,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const token = requireToken(req, res);
    if (!token) return;
    const userId = req.user!.id;
    const { examId, answers, question, answer, options, correctAnswer, topic, timeTaken } = req.body;

    try {
      const orchestrator = makeOrchestrator(token);

      // Mode A: full exam evaluation (owner-scoped; stored questions and answer keys are authoritative)
      if (
        typeof examId === 'string' &&
        examId.trim().length > 0 &&
        answers &&
        typeof answers === 'object' &&
        !Array.isArray(answers)
      ) {
        const output = await orchestrator.evaluate({
          examId: examId.trim(),
          userId,
          answers,
          timeTaken,
        });
        return res.status(200).json({ success: true, ...output });
      }

      // Mode B: stateless single-question practice evaluation (never persists exam results)
      if (typeof question === 'string' && question.trim().length > 0 && typeof answer === 'string') {
        const evaluation = await orchestrator.evaluateSingle(
          question.slice(0, 4000),
          answer.slice(0, 4000),
          Array.isArray(options) ? options.slice(0, 10).map(String) : [],
          typeof correctAnswer === 'string' ? correctAnswer.slice(0, 1000) : '',
          typeof topic === 'string' ? topic.slice(0, 200) : 'General'
        );
        return res.status(200).json({ evaluation });
      }

      logger.warn('[exam/evaluate] Missing required evaluation fields', {
        userId,
        hasExamId: Boolean(examId),
        hasAnswers: Boolean(answers),
        hasSingleQuestion: Boolean(question),
      });
      return res.status(400).json({
        error: 'Missing exam details',
        message: 'Some exam details were missing. Please reload the page and try submitting again.',
      });
    } catch (err: any) {
      logger.error('[exam/evaluate]', { message: err?.message, stack: err?.stack, userId });
      const status = typeof err?.status === 'number' && err.status >= 400 && err.status < 600 ? err.status : 500;
      const message =
        status === 403
          ? 'You do not have permission to grade this exam.'
          : status === 404
            ? 'We could not find that exam to grade. Please refresh and try again.'
            : 'We could not grade your answers right now. Please try submitting again.';
      return res.status(status).json({
        error: status === 403 ? 'Access denied' : 'Could not grade answers',
        message,
      });
    }
  })
);

// ── GET /api/exam/history ─────────────────────────────────────────────────────

router.get(
  '/history',
  authMiddleware,
  query('page').optional().isInt({ min: 1 }),
  query('limit').optional().isInt({ min: 1, max: 100 }),
  query('subject').optional().isString(),
  query('sortBy').optional().isIn(['created_at', 'percentage', 'score']),
  checkValidationResult,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const token = requireToken(req, res);
    if (!token) return;
    const userId = req.user!.id;
    const page = parseInt(req.query.page as string) || 1;
    const limit = parseInt(req.query.limit as string) || 10;
    const subject = req.query.subject as string | undefined;
    const sortBy = (req.query.sortBy as string) || 'created_at';

    try {
      const { data, total } = await makeOrchestrator(token).getHistory(userId, page, limit, subject, sortBy);
      return res.json({
        message: 'Exam history retrieved successfully',
        exams: data.map((r: any) => ({
          id: r.id, examId: r.exam_id,
          title: r.exam?.title ?? r.exams?.title ?? 'Untitled Exam',
          subject: r.exam?.title?.split(' - ')[0] ?? r.exams?.title?.split(' - ')[0] ?? 'General',
          type: r.exam?.type ?? r.exams?.type ?? 'OBJECTIVE',
          difficulty: r.exam?.difficulty ?? r.exams?.difficulty ?? 'medium',
          score: r.score, percentage: r.percentage, passed: r.passed,
          timeTaken: r.time_taken, correctAnswers: r.correct_answers,
          totalQuestions: r.total_questions, dateTaken: r.created_at,
          evaluations: Array.isArray(r.answers)
            ? r.answers.map((a: any) => ({
                score: typeof a?.score === 'number' ? a.score : (a?.isCorrect ? 10 : 0),
                isCorrect: Boolean(a?.isCorrect),
                topic: typeof a?.topic === 'string' && a.topic.trim() ? a.topic.trim() : 'General',
                feedback: typeof a?.feedback === 'string' ? a.feedback : '',
              }))
            : [],
        })),
        pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
      });
    } catch (error: any) {
      logger.error('[exam/history]', { message: error?.message, stack: error?.stack });
      return res.status(500).json({
        error: 'Failed to retrieve exam history',
        message: 'Unable to load your exam history right now.',
      });
    }
  })
);

// ── GET /api/exam ─────────────────────────────────────────────────────────────

router.get(
  '/',
  authMiddleware,
  paginationValidation,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const token = requireToken(req, res);
    if (!token) return;
    const userId = req.user!.id;
    const { page, limit } = clampPagination(req.query.page, req.query.limit);

    try {
      const { data: exams, total } = await makeOrchestrator(token).getUserExams(userId, page, limit);
      return res.json({
        message: 'Exams retrieved successfully',
        exams: exams.map(e => ({
          id: e.id, title: e.title, description: e.description, type: e.type,
          difficulty: e.difficulty, numQuestions: e.num_questions, timeLimit: e.time_limit,
          createdAt: e.created_at, updatedAt: e.updated_at,
        })),
        pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
      });
    } catch (error: any) {
      logger.error('[exam/list]', { message: error?.message, stack: error?.stack });
      return res.status(500).json({
        error: 'Failed to retrieve exams',
        message: 'Unable to load your exams right now.',
      });
    }
  })
);

// ── GET /api/exam/:id ─────────────────────────────────────────────────────────

router.get(
  '/:id',
  authMiddleware,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const token = requireToken(req, res);
    if (!token) return;
    const userId = req.user!.id;
    const { id } = req.params;

    try {
      // Pass userId so cache key is user-scoped (D4)
      const result = await makeOrchestrator(token).getExam(id, userId);
      if (!result) return res.status(404).json({ error: 'Exam not found' });
      return res.json({
        message: 'Exam retrieved successfully',
        exam: {
          id: result.exam.id, title: result.exam.title, description: result.exam.description,
          type: result.exam.type, difficulty: result.exam.difficulty,
          numQuestions: result.exam.num_questions, timeLimit: result.exam.time_limit,
          createdAt: result.exam.created_at, updatedAt: result.exam.updated_at,
        },
        questions: result.questions.map(q => ({
          id: q.id, question: q.question_text, options: q.options, topic: q.topic ?? null,
        })),
      });
    } catch (error: any) {
      logger.error('[exam/get]', { message: error?.message, stack: error?.stack });
      return res.status(500).json({
        error: 'Failed to retrieve exam',
        message: 'Unable to load this exam right now.',
      });
    }
  })
);

// ── POST /api/exam/:id/answer ─────────────────────────────────────────────────

router.post(
  '/:id/answer',
  authMiddleware,
  answerSubmissionValidation,
  examValidation.submitAnswer,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const token = requireToken(req, res);
    if (!token) return;
    const userId = req.user!.id;
    const { questionId, answer } = req.body;

    try {
      const orchestrator = makeOrchestrator(token);
      const result = await orchestrator.getExam(req.params.id, userId);
      if (!result) return res.status(404).json({ error: 'Exam not found' });
      const question = result.questions.find(q => q.id === questionId);
      if (!question) return res.status(404).json({ error: 'Question not found' });

      const evaluation = await orchestrator.evaluateSingle(
        question.question_text, answer, question.options, question.correct_answer, question.topic ?? 'General'
      );
      return res.json({
        message: 'Answer evaluated successfully',
        evaluation: { score: evaluation.score, feedback: evaluation.feedback, isCorrect: evaluation.isCorrect, correctAnswer: question.correct_answer },
      });
    } catch (error: any) {
      logger.error('[exam/answer]', { message: error?.message, stack: error?.stack });
      return res.status(500).json({
        error: 'Answer evaluation failed',
        message: 'Unable to check your answer right now. Please try again.',
      });
    }
  })
);

// ── POST /api/exam/:id/complete ───────────────────────────────────────────────

export const MAX_COMPLETE_ANSWER_CHARS = 4000;

export function validateCompleteExamAnswers(
  answers: Array<{ questionId: string; answer: string }>,
  storedQuestions: Array<{ id: string; question_text: string; options: string[]; correct_answer: string; topic?: string; points?: number }>
): { ok: true; pairs: Array<{ question: (typeof storedQuestions)[number]; answer: string }> } | { ok: false; error: string } {
  if (!Array.isArray(answers) || answers.length === 0) {
    return { ok: false, error: 'At least one answer is required.' };
  }
  if (answers.length > storedQuestions.length) {
    return {
      ok: false,
      error: `Too many answers submitted (${answers.length}) for an exam with ${storedQuestions.length} question(s).`,
    };
  }

  const qMap = new Map(storedQuestions.map((q) => [q.id, q]));
  const seenIds = new Set<string>();
  const pairs: Array<{ question: (typeof storedQuestions)[number]; answer: string }> = [];

  for (const ua of answers) {
    const qid = typeof ua?.questionId === 'string' ? ua.questionId.trim() : '';
    if (!qid || !qMap.has(qid)) {
      return { ok: false, error: `Unknown questionId in answers: ${qid || '(empty)'}` };
    }
    if (seenIds.has(qid)) {
      return { ok: false, error: `Duplicate questionId in answers: ${qid}` };
    }
    if (typeof ua?.answer !== 'string' || ua.answer.trim().length === 0 || ua.answer.length > MAX_COMPLETE_ANSWER_CHARS) {
      return { ok: false, error: `Each answer must be between 1 and ${MAX_COMPLETE_ANSWER_CHARS} characters.` };
    }
    seenIds.add(qid);
    pairs.push({ question: qMap.get(qid)!, answer: ua.answer.trim() });
  }

  return { ok: true, pairs };
}

router.post(
  '/:id/complete',
  authMiddleware,
  aiGenerationThrottler,
  examValidation.completeExam,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const token = requireToken(req, res);
    if (!token) return;
    const userId = req.user!.id;
    const { answers } = req.body;

    try {
      const orchestrator = makeOrchestrator(token);
      const result = await orchestrator.getExam(req.params.id, userId);
      if (!result) return res.status(404).json({ error: 'Exam not found' });

      // SEC-001: Reject over-limit, duplicate, unknown, or oversized answers before any AI call
      const checked = validateCompleteExamAnswers(answers, result.questions);
      if (!checked.ok) {
        return res.status(400).json({ error: checked.error });
      }

      const evaluations: any[] = [];
      let totalScore = 0;
      let totalMaxPoints = 0;
      let correctAnswers = 0;

      for (const { question: q, answer } of checked.pairs) {
        const ev = await orchestrator.evaluateSingle(
          q.question_text,
          answer,
          q.options,
          q.correct_answer,
          q.topic ?? 'General'
        );
        const maxPoints = typeof q.points === 'number' && q.points > 0 ? q.points : 10;
        const clampedScore = Math.max(0, Math.min(maxPoints, Number(ev.score) || 0));
        evaluations.push({ questionId: q.id, ...ev, score: clampedScore });
        totalScore += clampedScore;
        totalMaxPoints += maxPoints;
        if (ev.isCorrect) correctAnswers++;
      }

      const validatedCount = checked.pairs.length;
      const finalScore = totalMaxPoints > 0 ? Math.round((totalScore / totalMaxPoints) * 100) : 0;
      const percentage = validatedCount > 0 ? Math.round((correctAnswers / validatedCount) * 100) : 0;
      logger.info(`[exam/complete] Exam ${req.params.id} score ${finalScore}%`);
      return res.json({
        message: 'Exam completed successfully',
        results: {
          score: finalScore,
          percentage,
          totalQuestions: validatedCount,
          correctAnswers,
          evaluations,
        },
      });
    } catch (error: any) {
      logger.error('[exam/complete]', { message: error?.message, stack: error?.stack });
      return res.status(500).json({
        error: 'Exam completion failed',
        message: 'Unable to finalize your exam right now. Please try again.',
      });
    }
  })
);

// ── DELETE /api/exam/:id ──────────────────────────────────────────────────────

router.delete(
  '/:id',
  authMiddleware,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const token = requireToken(req, res);
    if (!token) return;
    const userId = req.user!.id;

    try {
      // C1: ownership check happens inside orchestrator.deleteExam
      await makeOrchestrator(token).deleteExam(req.params.id, userId);
      return res.json({ message: 'Exam deleted successfully' });
    } catch (error: any) {
      logger.error('[exam/delete]', { message: error?.message, stack: error?.stack });
      const isUnauthorized = typeof error?.message === 'string' && error.message.includes('Unauthorized');
      const isNotFound = typeof error?.message === 'string' && error.message.includes('not found');
      const status = isUnauthorized ? 403 : isNotFound ? 404 : 500;
      const message = isUnauthorized
        ? 'You do not have permission to delete this exam.'
        : isNotFound
          ? 'Exam not found.'
          : 'Unable to delete this exam right now. Please try again.';
      return res.status(status).json({ error: 'Exam deletion failed', message });
    }
  })
);

export default router;
