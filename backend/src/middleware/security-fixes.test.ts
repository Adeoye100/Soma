import express, { Request, Response } from 'express';
import request from 'supertest';
import {
  createThrottlingMiddleware,
  getThrottlingHealth,
  RequestThrottler,
} from '@/middleware/requestThrottling';
import {
  clampPagination,
  examValidation,
  paginationValidation,
} from '@/middleware/requestValidator';
import { validateCompleteExamAnswers } from '@/routes/exam';

describe('SEC-002: AI throttling fails closed on throttler store errors', () => {
  it('returns 503 without calling next() when checkThrottle throws, exposes degraded health, and recovers cleanly', async () => {
    const throttler = new RequestThrottler({
      windowMs: 15_000,
      maxRequests: 5,
      blockOnExceed: true,
      name: 'ai_test_throttler',
    });

    const spy = jest.spyOn(throttler, 'checkThrottle');
    spy.mockRejectedValueOnce(new Error('Redis INCR connection timeout'));

    const middleware = createThrottlingMiddleware(
      {
        windowMs: 15_000,
        maxRequests: 5,
        blockOnExceed: true,
        name: 'ai_test_throttler',
      },
      throttler
    );

    const handler = jest.fn((_req, res) => res.json({ ok: true }));
    const app = express();
    app.use(express.json());
    app.post('/ai-endpoint', middleware, handler);

    // 1. Outage -> MUST fail closed (503) and NEVER reach handler
    const failedRes = await request(app)
      .post('/ai-endpoint')
      .send({ prompt: 'generate exam' });
    expect(failedRes.status).toBe(503);
    expect(handler).not.toHaveBeenCalled();

    const degradedHealth = getThrottlingHealth();
    expect(degradedHealth.degraded).toBe(true);

    // 2. Recovery -> normal throttling resumes and clears degraded flag
    spy.mockRestore();
    const okRes = await request(app)
      .post('/ai-endpoint')
      .send({ prompt: 'generate exam fresh' });
    expect(okRes.status).toBe(200);
    expect(handler).toHaveBeenCalledTimes(1);
    expect(getThrottlingHealth().degraded).toBe(false);
  });
});

describe('SEC-001: exam complete validator blocks duplicate, oversized, and over-limit answers', () => {
  function buildValidationApp() {
    const app = express();
    app.use(express.json());
    app.post('/complete', examValidation.completeExam, (_req: Request, res: Response) => {
      res.json({ passedValidation: true });
    });
    return app;
  }

  const examId = '11111111-1111-4111-8111-111111111111';
  const q1 = '22222222-2222-4222-8222-222222222222';
  const q2 = '33333333-3333-4333-8333-333333333333';

  it('rejects duplicate questionIds with 400 before handler executes', async () => {
    const app = buildValidationApp();
    const res = await request(app)
      .post('/complete')
      .send({
        examId,
        answers: [
          { questionId: q1, answer: 'Option A' },
          { questionId: q1, answer: 'Option A' },
        ],
      });
    expect(res.status).toBe(400);
  });

  it('rejects individual answer strings exceeding 4000 characters with 400', async () => {
    const app = buildValidationApp();
    const res = await request(app)
      .post('/complete')
      .send({
        examId,
        answers: [{ questionId: q1, answer: 'x'.repeat(4005) }],
      });
    expect(res.status).toBe(400);
  });

  it('accepts distinct bounded answers cleanly', async () => {
    const app = buildValidationApp();
    const res = await request(app)
      .post('/complete')
      .send({
        examId,
        answers: [
          { questionId: q1, answer: 'Option A' },
          { questionId: q2, answer: 'Option B' },
        ],
      });
    expect(res.status).toBe(200);
    expect(res.body.passedValidation).toBe(true);
  });

  it('rejects unknown questionIds and over-limit answer arrays before AI evaluation', () => {
    const stored = [
      { id: q1, question_text: 'Q1', options: ['A', 'B'], correct_answer: 'A', points: 10 },
      { id: q2, question_text: 'Q2', options: ['A', 'B'], correct_answer: 'B', points: 10 },
    ];

    const unknownResult = validateCompleteExamAnswers(
      [{ questionId: '99999999-9999-4999-8999-999999999999', answer: 'A' }],
      stored
    );
    expect(unknownResult.ok).toBe(false);

    const overLimitResult = validateCompleteExamAnswers(
      [
        { questionId: q1, answer: 'A' },
        { questionId: q2, answer: 'B' },
        { questionId: '44444444-4444-4444-8444-444444444444', answer: 'C' },
      ],
      stored
    );
    expect(overLimitResult.ok).toBe(false);

    const duplicateResult = validateCompleteExamAnswers(
      [
        { questionId: q1, answer: 'A' },
        { questionId: q1, answer: 'A' },
      ],
      stored
    );
    expect(duplicateResult.ok).toBe(false);

    const validResult = validateCompleteExamAnswers(
      [
        { questionId: q1, answer: 'A' },
        { questionId: q2, answer: 'B' },
      ],
      stored
    );
    expect(validResult.ok).toBe(true);
  });
});

describe('SEC-005: shared pagination validation and service-level clamping', () => {
  function buildPaginationApp() {
    const app = express();
    const handler = jest.fn((req: Request, res: Response) => {
      res.json({
        page: req.query.page,
        limit: req.query.limit,
      });
    });
    app.get('/api/material', paginationValidation, handler);
    app.get('/api/exam', paginationValidation, handler);
    app.get('/api/result/user', paginationValidation, handler);
    return { app, handler };
  }

  it('rejects negative, zero, non-integer, and over-limit pagination parameters with 400 before the handler runs', async () => {
    const { app, handler } = buildPaginationApp();

    for (const path of ['/api/material', '/api/exam', '/api/result/user']) {
      for (const qs of ['?page=0', '?page=-2', '?page=abc', '?limit=0', '?limit=-5', '?limit=101', '?limit=1.5']) {
        const res = await request(app).get(`${path}${qs}`);
        expect(res.status).toBe(400);
      }
    }
    expect(handler).not.toHaveBeenCalled();

    const validRes = await request(app).get('/api/material?page=2&limit=50');
    expect(validRes.status).toBe(200);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('clamps unsafe pagination inputs at the service layer so DB ranges stay strictly bounded', () => {
    expect(clampPagination(-10, 50000)).toEqual({ page: 1, limit: 100, offset: 0 });
    expect(clampPagination(Number.NaN, 0)).toEqual({ page: 1, limit: 10, offset: 0 });
    expect(clampPagination(3, 25)).toEqual({ page: 3, limit: 25, offset: 50 });
    expect(clampPagination(999999, 100)).toEqual({ page: 1000, limit: 100, offset: 99900 });
  });
});

describe('SEC-008: Leaderboard bounded query and constant cache-key cardinality', () => {
  it('uses a single period-scoped cache key and bounded row limit regardless of arbitrary subject strings', async () => {
    const { LeaderboardService } = await import('@/services/leaderboardService');
    const { cacheService } = await import('@/infrastructure/cache');

    const cacheKeys: string[] = [];
    const cacheSpy = jest
      .spyOn(cacheService, 'cacheResponse')
      .mockImplementation(async (key: string, fetcher: () => Promise<any>) => {
        cacheKeys.push(key);
        return fetcher();
      });

    const limitSpy = jest.fn().mockResolvedValue({
      data: [
        { user_id: 'u1', percentage: 90, passed: true, exams: { title: 'Biology 101' } },
        { user_id: 'u2', percentage: 80, passed: true, exams: { title: 'Chemistry 101' } },
      ],
      error: null,
    });
    const orderSpy = jest.fn().mockReturnValue({ limit: limitSpy, gte: jest.fn().mockResolvedValue({ data: [], error: null }) });
    const selectResultsSpy = jest.fn().mockReturnValue({ order: orderSpy });

    const inSpy = jest.fn().mockResolvedValue({
      data: [{ id: 'u1', display_name: 'Ada', username: 'ada', current_streak: 3 }],
      error: null,
    });
    const selectProfilesSpy = jest.fn().mockReturnValue({ in: inSpy });

    const mockSupabase: any = {
      from: jest.fn((table: string) =>
        table === 'exam_results'
          ? { select: selectResultsSpy }
          : { select: selectProfilesSpy }
      ),
    };

    const bioBoard = await LeaderboardService.getLeaderboard('biology', 'alltime', 10, mockSupabase);
    const randomBoard = await LeaderboardService.getLeaderboard('random-attacker-subject-9999', 'alltime', 10, mockSupabase);

    expect(bioBoard).toHaveLength(1);
    expect(bioBoard[0].username).toBe('Ada');
    expect(randomBoard).toHaveLength(0);
    // Both arbitrary subject queries hit the exact same period snapshot cache key (no cache-key flooding)
    expect(cacheKeys).toEqual(['leaderboard:snapshot:alltime', 'leaderboard:snapshot:alltime']);
    // Query enforces an explicit upper row bound instead of an unbounded full-table scan
    expect(limitSpy).toHaveBeenCalledWith(2000);

    cacheSpy.mockRestore();
  });
});
