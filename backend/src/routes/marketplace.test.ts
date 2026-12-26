import express from 'express';
import request from 'supertest';
import marketplaceRouter, { invalidateMarketplaceCache } from './marketplace';
import { getClerkExamStore } from './exam';
import { ExamOrchestrator } from '@/modules/exam-orchestrator';
import { InMemoryStoreAdapter } from '@/adapters/store/in-memory.adapter';

describe('Community Exam Marketplace & Zero-AI Evaluation', () => {
  beforeEach(() => {
    const store = getClerkExamStore();
    if (store instanceof InMemoryStoreAdapter) {
      store.reset();
    }
    invalidateMarketplaceCache();
  });

  function buildAuthedApp(userId: string) {
    const app = express();
    app.use(express.json());
    app.use((req: any, _res, next) => {
      req.user = { id: userId, email: `${userId}@example.com`, role: 'student' };
      next();
    });
    app.use('/api/marketplace', marketplaceRouter);
    return app;
  }

  it('lists only public completed exams with zero scores/emails/answer keys, and blocks private exams', async () => {
    const store = getClerkExamStore();
    const evaluateSpy = jest.fn().mockRejectedValue(new Error('AI must NOT be called on Marketplace exams'));

    const orchestrator = new ExamOrchestrator(
      store,
      async () => [
        {
          question_text: 'What is the top node of a binary tree called?',
          question_type: 'SHORT_ANSWER',
          options: [],
          correct_answer: 'root node',
          explanation: 'The top node in a binary tree is the root node.',
          difficulty: 'medium',
          topic: 'Binary Trees',
          order_index: 0,
          points: 10,
        },
      ],
      evaluateSpy
    );

    const publicExam = await orchestrator.generate({
      userId: 'user_creator_1',
      title: 'Data Structures & Trees',
      courseCode: 'CSC 301',
      courseTitle: 'Data Structures & Trees',
      topics: 'Binary Trees, Recursion',
      type: 'SHORT_ANSWER',
      difficulty: 'medium',
      numQuestions: 1,
      timeLimit: 10,
      materials: [{ content: 'Binary tree root node fundamentals.', mimeType: 'text/plain' }],
      isPublic: true,
      creatorDisplayName: 'Opeyemi A.',
      creatorAvatarSeed: 'Opeyemi A.',
    });

    const privateExam = await orchestrator.generate({
      userId: 'user_creator_1',
      title: 'Private Pro Exam',
      courseCode: 'CSC 499',
      courseTitle: 'Private Pro Exam',
      topics: 'Compilers',
      type: 'OBJECTIVE',
      difficulty: 'hard',
      numQuestions: 1,
      timeLimit: 10,
      materials: [{ content: 'Compiler lexical analysis.', mimeType: 'text/plain' }],
      isPublic: false,
      creatorDisplayName: 'Opeyemi A.',
    });

    const app = buildAuthedApp('user_taker_2');

    const listRes = await request(app).get('/api/marketplace/exams?q=CSC+301');
    expect(listRes.status).toBe(200);
    expect(listRes.body.exams).toHaveLength(1);
    const card = listRes.body.exams[0];
    expect(card.courseCode).toBe('CSC 301');
    expect(card.creatorDisplayName).toBe('Opeyemi A.');
    expect(card.user_id).toBeUndefined();
    expect(card.score).toBeUndefined();
    expect(card.email).toBeUndefined();

    // Private exam cannot be started from Marketplace
    const privateStart = await request(app).post(`/api/marketplace/exams/${privateExam.exam.id}/start`);
    expect(privateStart.status).toBe(404);

    // Public exam starts with 0 battery and strips answer keys
    const startRes = await request(app).post(`/api/marketplace/exams/${publicExam.exam.id}/start`);
    expect(startRes.status).toBe(200);
    expect(startRes.body.zeroBatteryUsed).toBe(true);
    expect(startRes.body.exam.attemptCount).toBe(2);
    expect(startRes.body.questions).toHaveLength(1);
    expect(startRes.body.questions[0].correct_answer).toBeUndefined();
    expect(startRes.body.questions[0].correctAnswer).toBeUndefined();

    // Evaluating the public Marketplace exam as another student invokes ZERO AI calls
    const evalRes = await orchestrator.evaluate({
      examId: publicExam.exam.id,
      userId: 'user_taker_2',
      answers: { [startRes.body.questions[0].id]: 'The root node sits at the top.' },
    });

    expect(evaluateSpy).toHaveBeenCalledTimes(0);
    expect(evalRes.correctCount).toBe(1);
    expect(evalRes.scorePercent).toBe(100);

    // Non-owner evaluating the private exam is still strictly blocked (403)
    await expect(
      orchestrator.evaluate({
        examId: privateExam.exam.id,
        userId: 'user_taker_2',
        answers: {},
      })
    ).rejects.toMatchObject({ status: 403 });
  });

  it('replaces generic legacy titles with real topic titles and never leaks user_id or email', async () => {
    const store = getClerkExamStore();
    const orchestrator = new ExamOrchestrator(
      store,
      async () => [
        {
          question_text: 'What is normalization in relational databases?',
          question_type: 'OBJECTIVE',
          options: ['A) Reducing redundancy', 'B) Encrypting disks'],
          correct_answer: 'A) Reducing redundancy',
          explanation: 'Normalization organizes tables to reduce redundancy.',
          difficulty: 'medium',
          topic: 'Database Normalization',
          order_index: 0,
          points: 10,
        },
      ],
      jest.fn()
    );

    await orchestrator.generate({
      userId: 'user_legacy_99',
      title: 'Material Review Assessment',
      courseTitle: 'Material Review Assessment',
      topics: 'Database Normalization, SQL Joins',
      type: 'OBJECTIVE',
      difficulty: 'medium',
      numQuestions: 1,
      timeLimit: 15,
      materials: [{ content: 'Normalization eliminates update anomalies.', mimeType: 'text/plain' }],
      isPublic: true,
      creatorDisplayName: 'adeoye100',
    });

    const app = buildAuthedApp('user_student_viewer');
    const res = await request(app).get('/api/marketplace/exams');
    expect(res.status).toBe(200);
    expect(res.body.exams).toHaveLength(1);
    const card = res.body.exams[0];
    expect(card.courseTitle).toBe('Database Normalization · SQL Joins');
    expect(card.creatorDisplayName).toBe('adeoye100');
    expect(card.user_id).toBeUndefined();
    expect(card.email).toBeUndefined();
  });
});
