import crypto from 'crypto';
import express from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { FactCheckModule } from './index';
import { GroundedReference, SearchGroundingAdapter, sanitizeReferences } from '@/seams/search-grounding';
import { ExamOrchestrator } from '@/modules/exam-orchestrator';
import { InMemoryStoreAdapter } from '@/adapters/store/in-memory.adapter';
import { fakeEvaluateAnswer } from '@/adapters/ai/fake-ai.adapter';
import userRouter from '@/routes/user';
import { authMiddleware } from '@/middleware/auth';

class StubSearchAdapter implements SearchGroundingAdapter {
  public calls = 0;

  constructor(
    public readonly name: string,
    private readonly available: boolean,
    private readonly handler: (query: string) => Promise<GroundedReference[]>
  ) {}

  isAvailable(): boolean {
    return this.available;
  }

  async search(query: string): Promise<GroundedReference[]> {
    this.calls += 1;
    return this.handler(query);
  }
}

describe('FactCheckModule, Answer References & Study Reminder Routes', () => {
  it('fails over across search adapters, sanitizes unsafe URLs, and attaches verified references per question', async () => {
    const failingPrimary = new StubSearchAdapter('tavily', true, async () => {
      throw new Error('Upstream timeout');
    });

    const academicFallback = new StubSearchAdapter('wikipedia-openalex', true, async (query) => [
      {
        title: `Verified Guide: ${query}`,
        url: `https://en.wikipedia.org/wiki/${encodeURIComponent(query.replace(/\s+/g, '_'))}`,
        source: 'Wikipedia',
        snippet: `Authoritative facts about ${query}.`,
      },
      {
        title: 'Unsafe Local Link',
        url: 'http://127.0.0.1:8080/internal',
        source: 'Evil',
      },
      {
        title: 'Unsafe Script Link',
        url: 'javascript:alert(1)',
        source: 'XSS',
      },
    ]);

    const factChecker = new FactCheckModule([failingPrimary, academicFallback]);
    const materialCheck = await factChecker.buildFactCheckedContext(
      'Binary Search Trees\nA binary search tree stores left children smaller than the parent node.',
      'Data Structures'
    );

    expect(materialCheck.providerUsed).toBe('wikipedia-openalex');
    expect(materialCheck.references.length).toBeGreaterThan(0);
    expect(materialCheck.promptContext).toContain('FACT-CHECKED EXTERNAL REFERENCE CONTEXT');
    expect(materialCheck.references.every((r) => r.url.startsWith('https://'))).toBe(true);

    const attached = await factChecker.attachAnswerReferences(
      [
        {
          question_text: 'What is the average lookup time of a balanced binary search tree?',
          correct_answer: 'O(log n)',
          topic: 'Binary Search Trees',
          subject: 'Data Structures',
        },
      ],
      materialCheck.references,
      'Data Structures'
    );

    expect(attached).toHaveLength(1);
    expect(attached[0].references.length).toBeGreaterThan(0);
    expect(attached[0].references[0].url).toContain('https://en.wikipedia.org/wiki/');
    expect(sanitizeReferences([{ title: 'Metadata', url: 'http://169.254.169.254/latest', source: 'AWS' }])).toEqual([]);
  });

  it('hard-blocks explicit/unsafe Wikipedia results and discards off-topic links on binary tree questions', async () => {
    const pollutedAdapter = new StubSearchAdapter('wikipedia-openalex', true, async () => [
      {
        title: 'Child pornography',
        url: 'https://en.wikipedia.org/wiki/Child_pornography',
        source: 'Wikipedia',
        snippet: 'Unsafe unrelated article.',
      },
      {
        title: 'Materials and Structures',
        url: 'https://en.wikipedia.org/wiki/Materials_and_Structures',
        source: 'Wikipedia',
        snippet: 'Peer-reviewed civil engineering journal covering concrete and masonry.',
      },
      {
        title: 'Binary tree',
        url: 'https://en.wikipedia.org/wiki/Binary_tree',
        source: 'Wikipedia',
        snippet: 'In computer science, a binary tree is a tree data structure where the top node is the root node.',
      },
    ]);

    expect(
      sanitizeReferences([
        {
          title: 'Child pornography',
          url: 'https://en.wikipedia.org/wiki/Child_pornography',
          source: 'Wikipedia',
        },
        {
          title: 'Tree (disambiguation)',
          url: 'https://en.wikipedia.org/wiki/Tree_(disambiguation)',
          source: 'Wikipedia',
        },
      ])
    ).toEqual([]);

    const factChecker = new FactCheckModule([pollutedAdapter]);
    const attached = await factChecker.attachAnswerReferences(
      [
        {
          question_text: 'In a Binary Tree data structure, what is the designation given to the single node located at the very top?',
          correct_answer: 'root node',
          topic: 'Binary Tree',
          subject: 'Data Structures',
        },
      ],
      [
        {
          title: 'Materials and Structures',
          url: 'https://en.wikipedia.org/wiki/Materials_and_Structures',
          source: 'Wikipedia',
          snippet: 'Civil engineering materials journal.',
        },
      ],
      'Data Structures'
    );

    expect(attached[0].references).toHaveLength(1);
    expect(attached[0].references[0].title).toBe('Binary tree');
  });

  it('persists verified references on questions and returns them only after evaluation (not during generation)', async () => {
    const store = new InMemoryStoreAdapter();
    const orchestrator = new ExamOrchestrator(
      store,
      async () => [
        {
          question_text: 'Which storage engine is default in MySQL?',
          question_type: 'OBJECTIVE',
          options: ['InnoDB', 'MyISAM', 'Memory', 'CSV'],
          correct_answer: 'InnoDB',
          explanation: 'InnoDB supports ACID transactions.',
          difficulty: 'medium',
          topic: 'MySQL Engines',
          order_index: 0,
          points: 10,
          references: [
            {
              title: 'InnoDB',
              url: 'https://en.wikipedia.org/wiki/InnoDB',
              source: 'Wikipedia',
            },
          ],
        },
      ],
      fakeEvaluateAnswer
    );

    const generated = await orchestrator.generate({
      userId: 'user_ref_1',
      topics: 'MySQL',
      type: 'OBJECTIVE',
      difficulty: 'medium',
      numQuestions: 1,
      timeLimit: 10,
      materials: [{ content: 'InnoDB is the default storage engine in MySQL.', mimeType: 'text/plain' }],
    });

    // Pre-exam questions do not leak answer keys or references
    expect((generated.questions[0] as any).correct_answer).toBeUndefined();
    expect((generated.questions[0] as any).references).toBeUndefined();

    // Post-exam evaluation returns the verified reference links per answer
    const evalOut = await orchestrator.evaluate({
      examId: generated.exam.id,
      userId: 'user_ref_1',
      answers: { [generated.questions[0].id]: 'InnoDB' },
    });

    expect(evalOut.results[0].isCorrect).toBe(true);
    expect(evalOut.results[0].references).toEqual([
      {
        title: 'InnoDB',
        url: 'https://en.wikipedia.org/wiki/InnoDB',
        source: 'Wikipedia',
      },
    ]);
  });

  it('validates and isolates GET/PUT /api/user/study-reminder per authenticated user', async () => {
    const pair = crypto.generateKeyPairSync('rsa', {
      modulusLength: 2048,
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    });
    const prevKey = process.env.CLERK_JWT_KEY;
    process.env.CLERK_JWT_KEY = pair.publicKey;

    try {
      const sign = (sub: string) =>
        jwt.sign({ sub, email: `${sub}@example.com` }, pair.privateKey, {
          algorithm: 'RS256',
          expiresIn: '5m',
          keyid: 'rem_kid_1',
        });

      const app = express();
      app.use(express.json());
      app.use('/api/user', authMiddleware, userRouter);

      const aliceToken = sign('user_rem_alice');
      const bobToken = sign('user_rem_bob');

      // Invalid HH:MM format rejected with 400
      const badRes = await request(app)
        .put('/api/user/study-reminder')
        .set('Authorization', `Bearer ${aliceToken}`)
        .send({ enabled: true, reminderTime: '25:99' });
      expect(badRes.status).toBe(400);

      // Alice saves valid reminder preferences
      const saveRes = await request(app)
        .put('/api/user/study-reminder')
        .set('Authorization', `Bearer ${aliceToken}`)
        .send({
          enabled: true,
          reminderTime: '19:30',
          timezone: 'Africa/Lagos',
          daysOfWeek: [1, 2, 3, 4, 5],
          onboardingCompleted: true,
        });
      expect(saveRes.status).toBe(200);
      expect(saveRes.body.reminder).toMatchObject({
        enabled: true,
        reminderTime: '19:30',
        timezone: 'Africa/Lagos',
        daysOfWeek: [1, 2, 3, 4, 5],
        onboardingCompleted: true,
      });

      // Bob sees null (strict per-user isolation)
      const bobGet = await request(app)
        .get('/api/user/study-reminder')
        .set('Authorization', `Bearer ${bobToken}`);
      expect(bobGet.status).toBe(200);
      expect(bobGet.body.reminder).toBeNull();

      // Alice retrieves her saved reminder
      const aliceGet = await request(app)
        .get('/api/user/study-reminder')
        .set('Authorization', `Bearer ${aliceToken}`);
      expect(aliceGet.status).toBe(200);
      expect(aliceGet.body.reminder.reminderTime).toBe('19:30');
    } finally {
      if (prevKey !== undefined) {
        process.env.CLERK_JWT_KEY = prevKey;
      } else {
        delete process.env.CLERK_JWT_KEY;
      }
    }
  });
});
