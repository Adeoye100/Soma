/**
 * ExamOrchestrator — deep module for exam lifecycle management.
 *
 * Interface (3 primary methods + 4 query methods):
 *   generate(input)    — AI generation → persist → return exam + questions
 *   evaluate(input)    — score answers, save session, mark exam completed
 *   submit(input)      — legacy submit path (answers array with selectedOption)
 *   getExam(id)
 *   getUserExams(userId, page, limit)
 *   getHistory(userId, page, limit, subject?, sortBy?)
 *   deleteExam(id)
 *
 * All Supabase client creation, status-state transitions (draft → processing →
 * completed / failed), question mapping, cache invalidation, and AI dispatch
 * live here. The HTTP route in routes/exam.ts becomes a thin dispatcher.
 *
 * Dependencies are injected — never created internally:
 *   store   : SomaStore   (SupabaseStoreAdapter in prod, InMemoryStore in tests)
 *   generateAI : (config, materials) => Question[]  (geminiService.generateExam)
 *   evaluateAI : (question, answer)  => EvaluationResult (geminiService.evaluateAnswer)
 */
import {
  SomaStore,
  ExamRow,
  QuestionRow,
  ExamResultRow,
  ExamSessionRow,
  Page,
} from '@/seams/soma-store';
import { detectPromptInjection, isFillInGapExactMatch } from '@/services/geminiService';

function condenseShortText(raw: string, maxChars = 220): string {
  const cleaned = String(raw || '')
    .replace(/\s+/g, ' ')
    .replace(/^(?:(?:great\s+job|good\s+job|well\s+done|excellent(?:\s+work)?|nice\s+work)[!.,:\s-]+)+/i, '')
    .trim();
  if (!cleaned) return '';

  const sentences = cleaned.match(/[^.!?]+[.!?]+/g);
  if (sentences && sentences.length > 0) {
    let combined = sentences[0].trim();
    if (sentences.length > 1 && combined.length + 1 + sentences[1].trim().length <= maxChars) {
      combined = `${combined} ${sentences[1].trim()}`;
    }
    if (combined.length <= maxChars) return combined;
  }

  if (cleaned.length <= maxChars) return cleaned;
  const sliced = cleaned.slice(0, maxChars).replace(/\s+\S*$/, '').trim();
  return sliced.endsWith('.') || sliced.endsWith('!') || sliced.endsWith('?') ? sliced : `${sliced}.`;
}
import { clampPagination } from '@/middleware/requestValidator';
import { logger } from '@/shared/utils/logger';
import { GroundedReference, sanitizeReferences } from '@/seams/search-grounding';

// ── Re-exported from geminiService shape ──────────────────────────────────────

export interface AIExamConfig {
  subject: string;
  type: 'OBJECTIVE' | 'SHORT_ANSWER' | 'ESSAY' | 'TRUE_FALSE';
  difficulty: 'easy' | 'medium' | 'hard';
  numQuestions: number;
  timeLimit?: number;
}

export interface AIMaterial {
  content: string;
  mimeType: string;
  title?: string;
}

export interface AIQuestion {
  question_text: string;
  question_type: string;
  options: string[];
  correct_answer: string;
  explanation?: string;
  difficulty?: string;
  topic?: string;
  subject?: string;
  order_index?: number;
  points?: number;
  references?: GroundedReference[];
}

export interface AIEvaluationResult {
  score: number;
  feedback: string;
  isCorrect: boolean;
  topic: string;
}

// ── Input / output types ──────────────────────────────────────────────────────

export interface GenerateInput {
  userId: string;
  title?: string;
  topics: string;
  subject?: string;
  description?: string;
  type: 'OBJECTIVE' | 'SHORT_ANSWER' | 'ESSAY' | 'TRUE_FALSE';
  difficulty: 'easy' | 'medium' | 'hard';
  numQuestions: number;
  timeLimit?: number;
  materials: AIMaterial[];
  isPublic?: boolean;
  courseCode?: string | null;
  courseTitle?: string | null;
  creatorDisplayName?: string | null;
  creatorAvatarSeed?: string | null;
}

export interface GenerateOutput {
  exam: Pick<ExamRow, 'id' | 'title' | 'description' | 'type' | 'difficulty' | 'num_questions' | 'time_limit' | 'created_at'>;
  questions: Array<Pick<QuestionRow, 'id' | 'question_text' | 'question_type' | 'options' | 'difficulty' | 'topic' | 'order_index' | 'points'>>;
}

export interface EvaluateQuestionInput {
  id: string;
  question_text?: string;
  question?: string;
  question_type?: string;
  type?: string;
  options?: string[];
  correct_answer?: string;
  correctAnswer?: string;
  topic?: string;
  points?: number;
}

export interface EvaluateInput {
  examId: string;
  userId: string;
  answers: Record<string, string>; // questionId -> answer text
  questions?: EvaluateQuestionInput[]; // accepted for legacy callers but ignored; server stored questions are authoritative
  timeTaken?: number;
}

export interface EvaluateOutput {
  sessionId?: string;
  score: number;
  maxScore: number;
  scorePercent: number;
  correctCount: number;
  totalQuestions: number;
  grade: 'A' | 'B' | 'C' | 'D' | 'F';
  results: Array<{
    questionId: string;
    isCorrect: boolean;
    score: number;
    maxScore: number;
    userAnswer: string;
    correctAnswer: string;
    feedback: string;
    topic: string;
    references?: GroundedReference[];
  }>;
}

export interface SubmitInput {
  examId: string;
  userId: string;
  answers: Array<{ questionId: string; selectedOption: string }>;
}

export interface SubmitOutput {
  examId: string;
  userId: string;
  score: number;
  percentage: number;
  passed: boolean;
  timeTakenSeconds: number;
  totalQuestions: number;
  correctAnswers: number;
  answers: Array<{
    questionId: string;
    selectedOption: string;
    correctAnswer: string;
    isCorrect: boolean;
    explanation: string;
  }>;
}

// ── Injected AI function types ────────────────────────────────────────────────

export type GenerateAIFn = (config: AIExamConfig, materials: AIMaterial[]) => Promise<AIQuestion[]>;
export type EvaluateAIFn = (
  question: { question_text: string; options: string[]; correct_answer: string; topic: string },
  answer: { answer: string }
) => Promise<AIEvaluationResult>;

// ── ExamOrchestrator ──────────────────────────────────────────────────────────

export class ExamOrchestrator {
  constructor(
    private readonly store: SomaStore,
    private readonly generateAI: GenerateAIFn,
    private readonly evaluateAI: EvaluateAIFn
  ) {}

  // ── generate ───────────────────────────────────────────────────────────────

  async generate(input: GenerateInput): Promise<GenerateOutput> {
    const topicList = input.topics.split(',').map(t => t.trim());
    const derivedTitle =
      input.title ??
      topicList.slice(0, 3).join(', ') + (topicList.length > 3 ? '…' : '');

    // 1. Create exam record (status: draft)
    const cleanTopics = topicList.filter(Boolean).slice(0, 10);
    const exam = await this.store.createExam({
      title: derivedTitle,
      description: input.description ?? `Exam covering ${cleanTopics.length || topicList.length} topic(s)`,
      type: input.type,
      difficulty: input.difficulty,
      num_questions: input.numQuestions,
      time_limit: input.timeLimit,
      user_id: input.userId,
      status: 'draft',
      is_public: input.isPublic === true,
      course_code: input.courseCode ?? null,
      course_title: input.courseTitle ?? derivedTitle,
      creator_display_name: input.creatorDisplayName ?? null,
      creator_avatar_seed: input.creatorAvatarSeed ?? null,
      topics: cleanTopics,
      attempt_count: 1,
    });

    // 2. Mark processing
    await this.store.updateExamStatus(exam.id, input.userId, 'processing');

    // 3. AI generation — fail cleanly if it throws
    let generatedQuestions: AIQuestion[];
    try {
      generatedQuestions = await this.generateAI(
        {
          subject: input.subject ?? topicList[0] ?? 'General',
          type: input.type,
          difficulty: input.difficulty,
          numQuestions: input.numQuestions,
          timeLimit: input.timeLimit,
        },
        input.materials
      );
    } catch (err: any) {
      await this.store.updateExamStatus(exam.id, input.userId, 'failed', { error: err.message });
      throw err; // route will translate to 500
    }

    if (!generatedQuestions || generatedQuestions.length === 0) {
      await this.store.updateExamStatus(exam.id, input.userId, 'failed', {
        error: 'AI returned 0 questions',
      });
      throw new Error('No questions were generated. The material may be too short.');
    }

    logger.info(
      `[ExamOrchestrator] Generated ${generatedQuestions.length} questions for exam ${exam.id}. ` +
      `Sample: "${generatedQuestions[0]?.question_text?.slice(0, 60)}"`
    );

    // 4. Persist questions
    const questionRows = generatedQuestions.map((q, index) => ({
      exam_id: exam.id,
      user_id: input.userId,
      question_text: q.question_text,
      question_type: (q.question_type ?? input.type) as QuestionRow['question_type'],
      options: q.options ?? [],
      correct_answer: q.correct_answer,
      explanation: q.explanation ?? undefined,
      difficulty: (q.difficulty ?? input.difficulty) as QuestionRow['difficulty'],
      order_index: typeof q.order_index === 'number' ? Math.max(0, q.order_index) : index,
      points: q.points ?? 10,
      topic: q.topic ?? 'General',
      subject: q.subject ?? input.subject ?? topicList[0] ?? 'General',
      metadata: {
        topic: q.topic ?? 'General',
        subject: q.subject ?? input.subject ?? 'General',
        references: sanitizeReferences(q.references, 3),
      },
    }));

    let savedQuestions: QuestionRow[];
    try {
      savedQuestions = await this.store.insertQuestions(questionRows);
    } catch (err: any) {
      await this.store.updateExamStatus(exam.id, input.userId, 'failed', { error: err.message });
      throw err;
    }

    // 5. Mark completed
    await this.store.updateExamStatus(exam.id, input.userId, 'completed');

    return {
      exam: {
        id: exam.id,
        title: exam.title,
        description: exam.description,
        type: exam.type,
        difficulty: exam.difficulty,
        num_questions: exam.num_questions,
        time_limit: exam.time_limit,
        created_at: exam.created_at,
      },
      questions: savedQuestions.map(q => ({
        id: q.id,
        question_text: q.question_text,
        question_type: q.question_type,
        options: q.options,
        difficulty: q.difficulty,
        topic: q.topic,
        order_index: q.order_index,
        points: q.points,
      })),
    };
  }

  // ── evaluate ───────────────────────────────────────────────────────────────

  async evaluate(input: EvaluateInput): Promise<EvaluateOutput> {
    if (!input.examId || !input.userId) {
      throw Object.assign(new Error('Unauthorized: exam ownership context is required'), { status: 403 });
    }

    // N1 / H-01: Verify exam ownership at the seam, OR allow zero-AI evaluation strictly for a user
    // who explicitly started an active Marketplace session on a public exam.
    let exam = await this.store.getExam(input.examId, input.userId);
    let isMarketplaceAttempt = false;
    if (!exam) {
      const publicExam = this.store.getPublicExam
        ? await this.store.getPublicExam(input.examId)
        : null;
      if (publicExam && publicExam.is_public === true) {
        const activeSession = await this.store.getActiveSession(input.examId, input.userId);
        if (activeSession) {
          exam = publicExam;
          isMarketplaceAttempt = true;
        }
      }
    }
    if (!exam) {
      throw Object.assign(new Error('Unauthorized: exam not found or does not belong to this user'), {
        status: 403,
      });
    }

    // Authoritative server-stored questions and answer keys only; ignore any caller-supplied grading metadata.
    const storedQuestions = isMarketplaceAttempt && this.store.getPublicQuestions
      ? await this.store.getPublicQuestions(input.examId)
      : await this.store.getQuestions(input.examId, input.userId);
    if (storedQuestions.length === 0) {
      throw Object.assign(new Error('Exam questions not found'), { status: 404 });
    }

    const sanitizedAnswers: Record<string, string> = {};
    const results = await Promise.all(
      storedQuestions.map(async storedQ => {
        const rawAnswer = input.answers?.[storedQ.id];
        const userAnswer = typeof rawAnswer === 'string' ? rawAnswer.slice(0, 4000) : '';
        sanitizedAnswers[storedQ.id] = userAnswer;

        const qType = (storedQ.question_type ?? 'OBJECTIVE').toUpperCase();
        const correctAnswer = (storedQ.correct_answer ?? '').trim();
        const explanation = condenseShortText(storedQ.explanation ?? '');
        const maxPoints = typeof storedQ.points === 'number' && storedQ.points > 0 ? storedQ.points : 10;
        const topic = storedQ.topic ?? 'General';
        const references = sanitizeReferences((storedQ.metadata as any)?.references, 3);

        // Objective / True-False: direct comparison against stored answer key.
        if ((qType === 'OBJECTIVE' || qType === 'TRUE_FALSE') && correctAnswer.length > 0) {
          const isCorrect =
            userAnswer.trim().toLowerCase() === correctAnswer.toLowerCase();
          return {
            questionId: storedQ.id,
            isCorrect,
            score: isCorrect ? maxPoints : 0,
            maxScore: maxPoints,
            userAnswer,
            correctAnswer,
            feedback: explanation || (isCorrect ? 'Matches the correct answer.' : `Correct answer: ${correctAnswer}.`),
            topic,
            references,
          };
        }

        // Fill-in-the-Gap: length-capped, deterministic match first, prompt-injection guarded
        if (qType === 'FILL_IN_THE_GAP') {
          const boundedAnswer = userAnswer.trim().slice(0, 200);
          const isBlank = !boundedAnswer || boundedAnswer.toLowerCase() === 'no answer provided.';

          if (isBlank) {
            return {
              questionId: storedQ.id,
              isCorrect: false,
              score: 0,
              maxScore: maxPoints,
              userAnswer: boundedAnswer,
              correctAnswer,
              feedback: explanation || (correctAnswer ? `Expected: ${correctAnswer}.` : 'No answer provided.'),
              topic,
              references,
            };
          }

          if (correctAnswer.length > 0 && isFillInGapExactMatch(boundedAnswer, correctAnswer)) {
            return {
              questionId: storedQ.id,
              isCorrect: true,
              score: maxPoints,
              maxScore: maxPoints,
              userAnswer: boundedAnswer,
              correctAnswer,
              feedback: explanation || 'Matches the expected term.',
              topic,
              references,
            };
          }

          if (detectPromptInjection(boundedAnswer)) {
            logger.warn('[ExamOrchestrator] Blocked prompt-injection attempt in fill-in-the-gap answer', {
              examId: input.examId,
              questionId: storedQ.id,
            });
            return {
              questionId: storedQ.id,
              isCorrect: false,
              score: 0,
              maxScore: maxPoints,
              userAnswer: boundedAnswer,
              correctAnswer,
              feedback: explanation || (correctAnswer ? `Expected: ${correctAnswer}.` : 'Answer did not match the expected term.'),
              topic,
              references,
            };
          }
        }

        // Marketplace zero-AI guarantee: grade Short-Answer / Essay deterministically against the
        // stored model answer without invoking any LLM tokens when taking a Community Marketplace exam.
        if (isMarketplaceAttempt) {
          const normalizedUser = userAnswer.trim().toLowerCase();
          const isBlank = !normalizedUser || normalizedUser === 'no answer provided.';
          if (isBlank || detectPromptInjection(userAnswer)) {
            return {
              questionId: storedQ.id,
              isCorrect: false,
              score: 0,
              maxScore: maxPoints,
              userAnswer,
              correctAnswer,
              feedback: explanation || (correctAnswer ? `Model answer: ${correctAnswer}.` : 'No answer provided.'),
              topic,
              references,
            };
          }

          const stopSet = new Set(['the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'are', 'was', 'were', 'has', 'have', 'not']);
          const modelTokens = Array.from(
            new Set(
              correctAnswer
                .toLowerCase()
                .replace(/[^\w\s]/g, ' ')
                .split(/\s+/)
                .filter((w) => w.length >= 3 && !stopSet.has(w))
            )
          );
          const userTokenSet = new Set(
            normalizedUser
              .replace(/[^\w\s]/g, ' ')
              .split(/\s+/)
              .filter((w) => w.length >= 3)
          );
          const overlapCount = modelTokens.filter((t) => userTokenSet.has(t)).length;
          const ratio = modelTokens.length > 0 ? overlapCount / modelTokens.length : 0;
          const detScore = Math.round(Math.min(1, ratio / 0.6) * maxPoints);
          const detCorrect = ratio >= 0.45;

          return {
            questionId: storedQ.id,
            isCorrect: detCorrect,
            score: detScore,
            maxScore: maxPoints,
            userAnswer,
            correctAnswer,
            feedback: explanation || (detCorrect ? 'Key concepts match the model answer.' : `Expected key points: ${correctAnswer}.`),
            topic,
            references,
          };
        }

        // Short-answer / Essay: AI evaluation using stored question and stored answer key only
        const evaluation = await this.evaluateAI(
          {
            question_text: storedQ.question_text ?? '',
            options: storedQ.options ?? [],
            correct_answer: correctAnswer,
            topic,
          },
          { answer: userAnswer }
        );

        const rawAiScore = Number.isFinite(evaluation.score) ? evaluation.score : 0;
        const scaledScore = maxPoints === 10
          ? rawAiScore
          : Math.round(((Math.max(0, Math.min(10, rawAiScore)) / 10) * maxPoints) * 100) / 100;
        const clampedScore = Math.max(0, Math.min(maxPoints, scaledScore));
        return {
          questionId: storedQ.id,
          isCorrect: evaluation.isCorrect,
          score: clampedScore,
          maxScore: maxPoints,
          userAnswer,
          correctAnswer,
          feedback: condenseShortText(evaluation.feedback || explanation),
          topic: evaluation.topic || topic,
          references,
        };
      })
    );

    const totalScore   = results.reduce((s, r) => s + r.score, 0);
    const maxScore     = storedQuestions.reduce((s, q) => s + (typeof q.points === 'number' && q.points > 0 ? q.points : 10), 0);
    const scorePercent = maxScore > 0 ? Math.round((totalScore / maxScore) * 100) : 0;
    const correctCount = results.filter(r => r.isCorrect).length;

    // Persist session
    let sessionId: string | undefined;
    try {
      const session = await this.store.createSession({
        exam_id:         input.examId,
        user_id:         input.userId,
        status:          'completed',
        started_at:      new Date().toISOString(),
        submitted_at:    new Date().toISOString(),
        total_questions: storedQuestions.length,
        correct_answers: correctCount,
        score:           totalScore,
        score_percent:   scorePercent,
        answers:         sanitizedAnswers,
      });
      sessionId = session.id;
    } catch (err: any) {
      // Session save failing should not abort the response - log and continue
      logger.error('[ExamOrchestrator] Failed to save session', {
        examId: input.examId,
        error: err.message,
      });
    }

    // Persist exam result row so GET /api/exam/history and analytics reflect every completed exam
    try {
      await this.store.saveResult({
        exam_id:         input.examId,
        user_id:         input.userId,
        score:           totalScore,
        percentage:      scorePercent,
        passed:          scorePercent >= 60,
        time_taken:      typeof input.timeTaken === 'number' && Number.isFinite(input.timeTaken) && input.timeTaken >= 0
          ? Math.round(input.timeTaken)
          : 0,
        correct_answers: correctCount,
        total_questions: storedQuestions.length,
        answers:         results,
      });
    } catch (err: any) {
      logger.error('[ExamOrchestrator] Failed to save exam result', {
        examId: input.examId,
        error: err.message,
      });
    }

    // Mark exam completed under authenticated owner predicate
    await this.store.updateExamStatus(input.examId, input.userId, 'completed');

    const grade =
      scorePercent >= 90 ? 'A'
      : scorePercent >= 80 ? 'B'
      : scorePercent >= 70 ? 'C'
      : scorePercent >= 60 ? 'D'
      : 'F';

    return {
      sessionId,
      score: totalScore,
      maxScore,
      scorePercent,
      correctCount,
      totalQuestions: storedQuestions.length,
      grade,
      results,
    };
  }

  // ── evaluateSingle ─────────────────────────────────────────────────────────

  async evaluateSingle(
    question: string,
    answer: string,
    options: string[],
    correctAnswer: string,
    topic: string
  ): Promise<AIEvaluationResult> {
    return this.evaluateAI(
      { question_text: question, options, correct_answer: correctAnswer, topic },
      { answer }
    );
  }

  // ── submit (legacy answer-list path) ──────────────────────────────────────

  async submit(input: SubmitInput): Promise<SubmitOutput> {
    // C1 / N1: owner-scoped lookup at the store seam
    const exam = await this.store.getExam(input.examId, input.userId);
    if (!exam || exam.user_id !== input.userId) {
      throw Object.assign(new Error('Unauthorized: exam does not belong to this user'), { status: 403 });
    }

    const questions = await this.store.getQuestions(input.examId, input.userId);
    const qMap = new Map(questions.map(q => [q.id, q]));

    let correctCount = 0;
    const answerDetails = input.answers.map(a => {
      const q = qMap.get(a.questionId);
      const isCorrect = q ? q.correct_answer === a.selectedOption : false;
      if (isCorrect) correctCount++;
      return {
        questionId:     a.questionId,
        selectedOption: a.selectedOption,
        correctAnswer:  q?.correct_answer ?? '',
        isCorrect,
        explanation:    q?.explanation ?? '',
      };
    });

    const total      = input.answers.length;
    const percentage = total > 0 ? Math.round((correctCount / total) * 100) : 0;
    const passed     = percentage >= 50;

    // Update active session if one exists
    const activeSession = await this.store.getActiveSession(input.examId, input.userId);
    let timeTaken = 0;
    if (activeSession) {
      timeTaken = Math.round(
        (Date.now() - new Date(activeSession.started_at).getTime()) / 1000
      );
      await this.store.updateSession(activeSession.id, input.userId, {
        status:       'completed',
        completed_at: new Date().toISOString(),
        time_taken:   timeTaken,
        answers:      Object.fromEntries(
          input.answers.map(a => [a.questionId, a.selectedOption])
        ),
      });
    }

    // Save result
    await this.store.saveResult({
      exam_id:         input.examId,
      user_id:         input.userId,
      score:           correctCount * 10,
      total_questions: total,
      correct_answers: correctCount,
      percentage,
      passed,
      time_taken:      timeTaken,
      answers:         answerDetails,
      feedback:        passed ? 'Well done!' : 'Keep practicing!',
    });

    // Update user profile
    await this.store.upsertUserProfile(input.userId, {
      total_exams:    1,     // adapter merges with existing
      average_score:  percentage,
      best_score:     percentage,
      current_streak: passed ? 1 : 0,
      longest_streak: passed ? 1 : 0,
    });

    return {
      examId:           input.examId,
      userId:           input.userId,
      score:            correctCount * 10,
      percentage,
      passed,
      timeTakenSeconds: timeTaken,
      totalQuestions:   total,
      correctAnswers:   correctCount,
      answers:          answerDetails,
    };
  }

  // ── queries ────────────────────────────────────────────────────────────────

  /**
   * Fetch an exam with its questions.
   * Pass userId when the caller is authenticated so the cache key is
   * user-scoped and RLS-safe (D4 fix). Omit userId only for anonymous reads.
   */
  async getExam(id: string, userId: string) {
    if (!userId) return null;
    const exam = await this.store.getExam(id, userId);
    if (!exam || exam.user_id !== userId) return null;
    const questions = await this.store.getQuestions(id, userId);
    return { exam, questions };
  }

  async getUserExams(userId: string, page: number, limit: number): Promise<Page<ExamRow>> {
    const safe = clampPagination(page, limit);
    return this.store.getUserExams(userId, safe.page, safe.limit);
  }

  async getHistory(
    userId: string,
    page: number,
    limit: number,
    subject?: string,
    sortBy?: string
  ) {
    const safe = clampPagination(page, limit);
    return this.store.getExamHistory(userId, safe.page, safe.limit, subject, sortBy);
  }

  /**
   * Delete an exam. C1 / N1: enforces owner context through the store seam.
   */
  async deleteExam(id: string, userId: string): Promise<void> {
    const exam = await this.store.getExam(id, userId);
    if (!exam || exam.user_id !== userId) {
      throw Object.assign(new Error('Unauthorized: exam does not belong to this user'), { status: 403 });
    }
    return this.store.deleteExam(id, userId);
  }
}
