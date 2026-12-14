import crypto from 'crypto';
import zlib from 'zlib';
import express from 'express';
import jwt from 'jsonwebtoken';
import JSZip from 'jszip';
import request from 'supertest';

import resultRouter from './result';
import materialRouter from './material';
import healthRouter from './health';
import userRouter from './user';
import documentsFreeRouter from './documents-free';
import { authMiddleware } from '@/middleware/auth';
import { ExamResultService, MaterialService } from '@/services/supabaseService';
import {
  FileSecurityValidator,
  createFileValidationConfig,
  assertSafeScannerEndpoint,
} from '@/services/file-processing/FileSecurityValidator';
import { FreeOcrService } from '@/services/file-processing/FreeOcrService';
import { verifyClerkToken, assertSafeClerkJwksUrl } from '@/services/clerkAuthVerifier';
import { DailyExamLimitService } from '@/services/dailyExamLimitService';
import {
  MaterialReplicaService,
  decompressMaterialText,
} from '@/services/materialReplicaService';
import { LeaderboardService } from '@/services/leaderboardService';
import { ClerkSupabaseStoreAdapter } from '@/adapters/store/clerk-supabase.adapter';
import { DistributedRateLimitStore } from '@/middleware/distributedRateLimit';
import { buildAllowedCorsOrigins } from '@/config';

describe('Security & Architecture Hardening Verification', () => {
  let privateKey: string;
  let publicKey: string;
  let savedClerkKey: string | undefined;
  let savedIssuer: string | undefined;
  let savedAudience: string | undefined;

  const signToken = (claims: Record<string, unknown>) =>
    jwt.sign(claims, privateKey, { algorithm: 'RS256', expiresIn: '5m', keyid: 'sec_kid_1' });

  beforeAll(() => {
    const pair = crypto.generateKeyPairSync('rsa', {
      modulusLength: 2048,
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    });
    privateKey = pair.privateKey;
    publicKey = pair.publicKey;
    savedClerkKey = process.env.CLERK_JWT_KEY;
    savedIssuer = process.env.CLERK_ISSUER;
    savedAudience = process.env.CLERK_AUDIENCE;
    process.env.CLERK_JWT_KEY = publicKey;
    delete process.env.CLERK_ISSUER;
    delete process.env.CLERK_AUDIENCE;
  });

  afterAll(() => {
    if (savedClerkKey === undefined) delete process.env.CLERK_JWT_KEY;
    else process.env.CLERK_JWT_KEY = savedClerkKey;
    if (savedIssuer === undefined) delete process.env.CLERK_ISSUER;
    else process.env.CLERK_ISSUER = savedIssuer;
    if (savedAudience === undefined) delete process.env.CLERK_AUDIENCE;
    else process.env.CLERK_AUDIENCE = savedAudience;
  });

  afterEach(() => {
    jest.restoreAllMocks();
    delete process.env.CLERK_ISSUER;
    delete process.env.CLERK_AUDIENCE;
  });

  describe('SEC-01, SEC-02, SEC-10: Owner-scoped persistence & route ordering', () => {
    const app = express();
    app.use(express.json());
    app.use('/api/result', authMiddleware, resultRouter);
    app.use('/api/material', authMiddleware, materialRouter);

    const userAToken = () => signToken({ sub: 'user_A', email: 'alice@example.com' });
    const userBToken = () => signToken({ sub: 'user_B', email: 'bob@example.com' });

    it('blocks User A from reading or deleting User B results and resolves /analytics/summary before /:id', async () => {
      const resultsStore = [
        {
          id: 'res-b-1',
          exam_id: '11111111-1111-4111-8111-111111111111',
          user_id: 'user_B',
          score: 92,
          total_questions: 10,
          correct_answers: 9,
          time_taken: 120,
          answers: [],
          feedback: 'Great work',
          created_at: new Date().toISOString(),
        },
      ];

      jest.spyOn(ExamResultService, 'findByExamIdForUser').mockImplementation(async (examId, userId) => {
        const matched = resultsStore.filter((r) => r.exam_id === examId && r.user_id === userId);
        return { data: matched as any, total: matched.length };
      });
      jest.spyOn(ExamResultService, 'findByIdForUser').mockImplementation(async (id, userId) => {
        return (resultsStore.find((r) => r.id === id && r.user_id === userId) as any) || null;
      });
      jest.spyOn(ExamResultService, 'deleteForUser').mockImplementation(async (id, userId) => {
        const idx = resultsStore.findIndex((r) => r.id === id && r.user_id === userId);
        if (idx === -1) return false;
        resultsStore.splice(idx, 1);
        return true;
      });
      jest.spyOn(ExamResultService, 'findByUserId').mockImplementation(async (userId) => {
        const matched = resultsStore.filter((r) => r.user_id === userId);
        return { data: matched as any, total: matched.length };
      });

      // User A cannot see User B's result by examId
      const examListA = await request(app)
        .get('/api/result/exam/11111111-1111-4111-8111-111111111111')
        .set('Authorization', `Bearer ${userAToken()}`);
      expect(examListA.status).toBe(200);
      expect(examListA.body.results).toHaveLength(0);

      // User A cannot read User B's result by ID
      const getByIdA = await request(app)
        .get('/api/result/res-b-1')
        .set('Authorization', `Bearer ${userAToken()}`);
      expect(getByIdA.status).toBe(404);

      // User A cannot delete User B's result; store remains intact
      const delA = await request(app)
        .delete('/api/result/res-b-1')
        .set('Authorization', `Bearer ${userAToken()}`);
      expect(delA.status).toBe(404);
      expect(resultsStore).toHaveLength(1);

      // /analytics/summary is NOT intercepted by /:id
      const analyticsB = await request(app)
        .get('/api/result/analytics/summary')
        .set('Authorization', `Bearer ${userBToken()}`);
      expect(analyticsB.status).toBe(200);
      expect(analyticsB.body.analytics.totalExams).toBe(1);
      expect(analyticsB.body.analytics.bestScore).toBe(92);

      // Owner User B can delete their own result
      const delB = await request(app)
        .delete('/api/result/res-b-1')
        .set('Authorization', `Bearer ${userBToken()}`);
      expect(delB.status).toBe(200);
      expect(resultsStore).toHaveLength(0);
    });

    it('blocks User A from reading or deleting User B material (SEC-02)', async () => {
      const materialStore = [
        {
          id: 'mat-b-1',
          user_id: 'user_B',
          title: 'Private Notes',
          description: '',
          content: 'Secret notes',
          mime_type: 'text/plain',
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        },
      ];

      jest.spyOn(MaterialService, 'findByIdForUser').mockImplementation(async (id, userId) => {
        return (materialStore.find((m) => m.id === id && m.user_id === userId) as any) || null;
      });
      jest.spyOn(MaterialService, 'deleteForUser').mockImplementation(async (id, userId) => {
        const idx = materialStore.findIndex((m) => m.id === id && m.user_id === userId);
        if (idx === -1) return false;
        materialStore.splice(idx, 1);
        return true;
      });

      const readA = await request(app)
        .get('/api/material/mat-b-1')
        .set('Authorization', `Bearer ${userAToken()}`);
      expect(readA.status).toBe(404);

      const delA = await request(app)
        .delete('/api/material/mat-b-1')
        .set('Authorization', `Bearer ${userAToken()}`);
      expect(delA.status).toBe(404);
      expect(materialStore).toHaveLength(1);

      const delB = await request(app)
        .delete('/api/material/mat-b-1')
        .set('Authorization', `Bearer ${userBToken()}`);
      expect(delB.status).toBe(200);
      expect(materialStore).toHaveLength(0);
    });
  });

  describe('SEC-04 & SEC-05: Fail-closed scanning, archive budget, and bounded OCR queue', () => {
    it('rejects EICAR test signatures, disguised PE executables, and PDF JavaScript payloads', async () => {
      const validator = new FileSecurityValidator(createFileValidationConfig(5 * 1024 * 1024, true));

      const eicar = Buffer.from(
        'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*',
        'utf8'
      );
      const eicarRes = await validator.validateBuffer(eicar, 'notes.txt', 'u1');
      expect(eicarRes.valid).toBe(false);
      expect(eicarRes.error?.code).toBe('MALWARE_DETECTED');

      const fakeExe = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(64, 0x41)]);
      const exeRes = await validator.validateBuffer(fakeExe, 'notes.txt', 'u1');
      expect(exeRes.valid).toBe(false);
      expect(['MIME_TYPE_MISMATCH', 'MALWARE_DETECTED']).toContain(exeRes.error?.code);

      const jsPdf = Buffer.from('%PDF-1.4\n1 0 obj << /S /JavaScript /JS (app.alert(1)) >> endobj\n%%EOF', 'utf8');
      const pdfRes = await validator.validateBuffer(jsPdf, 'lecture.pdf', 'u1');
      expect(pdfRes.valid).toBe(false);
      expect(pdfRes.error?.code).toBe('MALWARE_DETECTED');
    });

    it('fails closed when an external malware scanner is unreachable', async () => {
      const validator = new FileSecurityValidator(
        createFileValidationConfig(5 * 1024 * 1024, true, {
          malwareScanEndpoint: 'http://127.0.0.1:1/unreachable-scanner',
        })
      );

      const benign = Buffer.from('Clean study notes about biology and chemistry.', 'utf8');
      const res = await validator.validateBuffer(benign, 'biology.txt', 'u1');
      expect(res.valid).toBe(false);
      expect(res.error?.code).toBe('MALWARE_DETECTED');
    });

    it('rejects ZIP bombs, path traversal entries, and embedded macros in Office archives', async () => {
      const ocr = new FreeOcrService({ maxConcurrentOcr: 1, maxOcrQueueSize: 1 });

      // 1. Embedded VBA macro binary
      const macroZip = new JSZip();
      macroZip.file('word/document.xml', '<w:document><w:body><w:p><w:r><w:t>Hello</w:t></w:r></w:p></w:body></w:document>');
      macroZip.file('word/vbaProject.bin', Buffer.from('macro payload'));
      const macroBuf = await macroZip.generateAsync({ type: 'nodebuffer' });
      await expect(ocr.extractTextFromDocx(macroBuf)).rejects.toThrow(/macros/i);

      // 2. Path traversal entry
      const traversalZip = new JSZip();
      traversalZip.file('../escape.txt', 'evil');
      await expect(ocr.validateZipArchiveBudget(traversalZip, 200)).rejects.toThrow(/could not be opened safely/i);

      // 3. High compression-ratio ZIP bomb (> 100:1, > 1 MB uncompressed)
      const bombZip = new JSZip();
      bombZip.file('word/document.xml', 'A'.repeat(2 * 1024 * 1024));
      const bombBuf = await bombZip.generateAsync({
        type: 'nodebuffer',
        compression: 'DEFLATE',
        compressionOptions: { level: 9 },
      });
      await expect(ocr.extractTextFromDocx(bombBuf)).rejects.toThrow(/could not be opened safely/i);
    });

    it('rejects OCR requests with 503 when the OCR wait queue is saturated', async () => {
      const ocr = new FreeOcrService({ maxConcurrentOcr: 1, maxOcrQueueSize: 1 }) as any;
      // Occupy the active slot and the 1 allowed waiter
      await ocr.acquireOcrSlot();
      const pendingWaiter = ocr.acquireOcrSlot();

      // Next request exceeds maxOcrQueueSize=1 and fails immediately with 503 OCR_QUEUE_FULL
      await expect(ocr.acquireOcrSlot()).rejects.toMatchObject({
        statusCode: 503,
        code: 'OCR_QUEUE_FULL',
      });

      // Clean up queued waiter
      ocr.releaseOcrSlot();
      await pendingWaiter;
      ocr.releaseOcrSlot();
    });
  });

  describe('SEC-06, SEC-07, SEC-08, SEC-09: Health, Leaderboard, Avatar, & Token Trust', () => {
    it('keeps public health minimal and protects /api/health/detailed without leaking key prefixes (SEC-06)', async () => {
      const app = express();
      app.use('/api/health', healthRouter);
      app.use('/api/documents', documentsFreeRouter);

      const pubHealth = await request(app).get('/api/health');
      expect(pubHealth.status).toBe(200);
      expect(pubHealth.body.status).toBe('healthy');
      expect(pubHealth.body.environment).toBeUndefined();
      expect(pubHealth.body.memory).toBeUndefined();

      const docHealth = await request(app).get('/api/documents/health');
      expect(docHealth.status).toBe(200);
      expect(docHealth.body.processors).toBeUndefined();
      expect(docHealth.body.capabilities).toBeUndefined();

      const unauthDetailed = await request(app).get('/api/health/detailed');
      expect(unauthDetailed.status).toBe(401);

      const studentToken = signToken({ sub: 'student_1', email: 'student@school.edu' });
      const studentDetailed = await request(app)
        .get('/api/health/detailed')
        .set('Authorization', `Bearer ${studentToken}`);
      expect(studentDetailed.status).toBe(403);

      const adminToken = signToken({ sub: 'admin_1', email: 'adeoyeopeyemi951@gmail.com' });
      const adminDetailed = await request(app)
        .get('/api/health/detailed')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(adminDetailed.status).toBe(200);
      expect(JSON.stringify(adminDetailed.body)).not.toContain('prefix');
      expect(adminDetailed.body.services.ai.availableKeys).toBeUndefined();
    });

    it('omits raw userId from leaderboard output and applies the subject filter (SEC-07)', async () => {
      const fakeRows = [
        { user_id: 'uid-secret-1', score: 90, passed: true, percentage: 90, created_at: new Date().toISOString(), exams: { title: 'Physics - Mechanics' } },
        { user_id: 'uid-secret-2', score: 98, passed: true, percentage: 98, created_at: new Date().toISOString(), exams: { title: 'Biology - Genetics' } },
      ];
      const fakeProfiles = [
        { id: 'uid-secret-1', username: 'newton', display_name: 'Isaac N.', current_streak: 5 },
        { id: 'uid-secret-2', username: 'mendel', display_name: 'Gregor M.', current_streak: 3 },
      ];

      const fakeSupabase: any = {
        from: (table: string) => {
          if (table === 'exam_results') {
            const chain: any = {
              order: () => chain,
              limit: () => chain,
              gte: () => Promise.resolve({ data: fakeRows, error: null }),
              then: (resolve: any) => resolve({ data: fakeRows, error: null }),
            };
            return {
              select: () => chain,
            };
          }
          return {
            select: () => ({
              in: () => Promise.resolve({ data: fakeProfiles, error: null }),
            }),
          };
        },
      };

      const physicsBoard = await LeaderboardService.getLeaderboard('physics', 'alltime', 10, fakeSupabase);
      expect(physicsBoard).toHaveLength(1);
      expect(physicsBoard[0].username).toBe('Isaac N.');
      expect((physicsBoard[0] as any).userId).toBeUndefined();
      expect((physicsBoard[0] as any).country).toBeUndefined();
    });

    it('rejects avatar uploads with spoofed image MIME types using magic-byte validation (SEC-08)', async () => {
      const app = express();
      app.use('/api/user', authMiddleware, userRouter);
      const token = signToken({ sub: 'user_avatar_1', email: 'learner@school.edu' });

      const htmlDisguisedAsPng = Buffer.from('<html><script>alert(1)</script></html>', 'utf8');
      const res = await request(app)
        .post('/api/user/avatar')
        .set('Authorization', `Bearer ${token}`)
        .attach('avatar', htmlDisguisedAsPng, {
          filename: 'avatar.png',
          contentType: 'image/png',
        });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe('Invalid photo');
    });

    it('enforces Clerk issuer/audience constraints and normalizes forged admin role claims (SEC-09, NEW-04)', async () => {
      process.env.CLERK_ISSUER = 'https://clerk.somma.app';
      process.env.CLERK_AUDIENCE = 'somma-api';

      const wrongIssuerToken = signToken({
        sub: 'user_evil',
        email: 'evil@example.com',
        iss: 'https://evil.example.com',
        aud: 'somma-api',
      });
      await expect(verifyClerkToken(wrongIssuerToken)).rejects.toThrow(/issuer/i);

      const wrongAudToken = signToken({
        sub: 'user_evil',
        email: 'evil@example.com',
        iss: 'https://clerk.somma.app',
        aud: 'wrong-app',
      });
      await expect(verifyClerkToken(wrongAudToken)).rejects.toThrow(/audience/i);

      const forgedAdminRoleToken = signToken({
        sub: 'user_forged',
        email: 'regular@example.com',
        role: 'admin',
        iss: 'https://clerk.somma.app',
        aud: 'somma-api',
      });
      const verified = await verifyClerkToken(forgedAdminRoleToken);
      expect(verified.role).toBe('student');

      const quotaSvc = new DailyExamLimitService({ persistToDisk: false });
      expect(quotaSvc.isExemptUser({ id: verified.id, email: verified.email, role: 'admin' })).toBe(false);
    });
  });

  describe('NEW-02, NEW-03, NEW-05, NEW-07: Bounded decompression, fail-closed prod replicas, & atomic quota slots', () => {
    it('rejects gzip decompression bombs exceeding maxOutputLength (NEW-03)', async () => {
      const bigText = 'Z'.repeat(200_000);
      const gzBase64 = zlib.gzipSync(Buffer.from(bigText, 'utf8'), { level: 9 }).toString('base64');

      await expect(decompressMaterialText(gzBase64, 16_384)).rejects.toThrow();
    });

    it('fails closed in production-like mode without local disk fallback and returns false on unmatched delete (NEW-02, NEW-07)', async () => {
      const prodLikeService = new MaterialReplicaService({
        useRemoteDb: false,
        allowLocalFallback: false,
        persistToDisk: false,
      });

      const saved = await prodLikeService.saveReplica({
        userId: 'user_prod_1',
        fileName: 'notes.txt',
        mimeType: 'text/plain',
        originalFileSize: 100,
        extractedText: 'Sample study notes for production fail-closed test.',
      });
      expect(saved).toBeNull();

      const deleted = await prodLikeService.deleteReplica('nonexistent-id', 'user_prod_1');
      expect(deleted).toBe(false);
    });

    it('atomically reserves daily exam quota slots and rolls back cleanly on failure (NEW-05)', () => {
      const quotaSvc = new DailyExamLimitService({ dailyLimit: 3, persistToDisk: false });
      const r1 = quotaSvc.reserveQuotaSlot('u_atomic', 'atomic@student.edu');
      const r2 = quotaSvc.reserveQuotaSlot('u_atomic', 'atomic@student.edu');
      const r3 = quotaSvc.reserveQuotaSlot('u_atomic', 'atomic@student.edu');
      const r4 = quotaSvc.reserveQuotaSlot('u_atomic', 'atomic@student.edu');

      expect(r1.allowed).toBe(true);
      expect(r2.allowed).toBe(true);
      expect(r3.allowed).toBe(true);
      expect(r4.allowed).toBe(false);

      // Rolling back one failed generation frees exactly one slot
      r3.rollback();
      const r5 = quotaSvc.reserveQuotaSlot('u_atomic', 'atomic@student.edu');
      expect(r5.allowed).toBe(true);
    });

    it('isolates Knowledge Vault pinned questions strictly per authenticated user (/api/user/pins)', async () => {
      const app = express();
      app.use(express.json());
      app.use('/api/user', authMiddleware, userRouter);

      const aliceToken = signToken({ sub: 'user_pin_alice', email: 'alice@example.com' });
      const bobToken = signToken({ sub: 'user_pin_bob', email: 'bob@example.com' });

      const putRes = await request(app)
        .put('/api/user/pins')
        .set('Authorization', `Bearer ${aliceToken}`)
        .send({
          id: 'question:q-pin-1',
          question: 'What is ACID in databases?',
          answer: 'Atomicity, Consistency, Isolation, Durability',
          topic: 'Databases',
          sourceTitle: 'DB Midterm',
        });
      expect(putRes.status).toBe(200);
      expect(putRes.body.pin.id).toBe('question:q-pin-1');

      const aliceList = await request(app)
        .get('/api/user/pins')
        .set('Authorization', `Bearer ${aliceToken}`);
      expect(aliceList.status).toBe(200);
      expect(aliceList.body.pins).toHaveLength(1);

      const bobList = await request(app)
        .get('/api/user/pins')
        .set('Authorization', `Bearer ${bobToken}`);
      expect(bobList.status).toBe(200);
      expect(bobList.body.pins).toHaveLength(0);

      const bobDelete = await request(app)
        .delete('/api/user/pins/question:q-pin-1')
        .set('Authorization', `Bearer ${bobToken}`);
      expect(bobDelete.status).toBe(404);

      const aliceDelete = await request(app)
        .delete('/api/user/pins/question:q-pin-1')
        .set('Authorization', `Bearer ${aliceToken}`);
      expect(aliceDelete.status).toBe(200);
      expect(aliceDelete.body.deleted).toBe(true);
    });
  });

  describe('Production Security Review (H-02, H-03, H-04, M-01, M-03)', () => {
    it('applies owner user_id predicates on ClerkSupabaseStoreAdapter mutations and question reads (H-02)', async () => {
      const recordedFilters: Array<{ table: string; op: string; col: string; val: unknown }> = [];

      const makeChain = (table: string, op: string, singleData: unknown = null) => {
        const chain: any = {
          eq(col: string, val: unknown) {
            recordedFilters.push({ table, op, col, val });
            return chain;
          },
          order() {
            return Promise.resolve({ data: [], error: null });
          },
          single() {
            return Promise.resolve({ data: singleData, error: null });
          },
          then(resolve: any) {
            return Promise.resolve({ data: singleData, error: null }).then(resolve);
          },
        };
        return chain;
      };

      const fakeDb: any = {
        from: (table: string) => ({
          select: () => makeChain(table, 'select', table === 'clerk_exams' ? { id: 'ex-1', user_id: 'owner_a' } : null),
          update: () => makeChain(table, 'update'),
          delete: () => makeChain(table, 'delete'),
        }),
      };

      const adapter = new ClerkSupabaseStoreAdapter(fakeDb);
      await adapter.updateExamStatus('ex-1', 'owner_a', 'completed');
      await adapter.updateSession('sess-1', 'owner_a', { status: 'completed' });
      await adapter.deleteExam('ex-1', 'owner_a');

      expect(recordedFilters).toEqual(
        expect.arrayContaining([
          { table: 'clerk_exams', op: 'update', col: 'id', val: 'ex-1' },
          { table: 'clerk_exams', op: 'update', col: 'user_id', val: 'owner_a' },
          { table: 'clerk_exam_sessions', op: 'update', col: 'id', val: 'sess-1' },
          { table: 'clerk_exam_sessions', op: 'update', col: 'user_id', val: 'owner_a' },
          { table: 'clerk_exams', op: 'delete', col: 'id', val: 'ex-1' },
          { table: 'clerk_exams', op: 'delete', col: 'user_id', val: 'owner_a' },
        ])
      );

      // Foreign getQuestions returns [] when getExam returns null
      const denyingDb: any = {
        from: (table: string) => ({
          select: () => makeChain(table, 'select', null),
        }),
      };
      const denyingAdapter = new ClerkSupabaseStoreAdapter(denyingDb);
      expect(await denyingAdapter.getQuestions('ex-1', 'attacker_b')).toEqual([]);
    });

    it('reports signature-heuristics mode explicitly, fails closed when full scan is required, and blocks SSRF scanner URLs (H-03)', async () => {
      const heuristicValidator = new FileSecurityValidator(
        createFileValidationConfig(10 * 1024 * 1024, true)
      );
      const cleanTxt = Buffer.from('Clean lecture notes on distributed systems.', 'utf8');
      const res = await heuristicValidator.validateBuffer(cleanTxt, 'notes.txt', 'text/plain', 'u1');
      expect(res.valid).toBe(true);
      expect(res.metadata?.scanResult?.scanEngine).toBe('signature-heuristics');

      const strictValidator = new FileSecurityValidator(
        createFileValidationConfig(10 * 1024 * 1024, true, { requireFullMalwareScan: true })
      );
      const strictRes = await strictValidator.validateBuffer(cleanTxt, 'notes.txt', 'text/plain', 'u1');
      expect(strictRes.valid).toBe(false);
      expect(strictRes.error?.code).toBe('MALWARE_DETECTED');

      expect(() => assertSafeScannerEndpoint('http://169.254.169.254/latest/meta-data')).toThrow(/metadata/i);
      const prevEnv = process.env.NODE_ENV;
      try {
        process.env.NODE_ENV = 'production';
        expect(() => assertSafeScannerEndpoint('http://scanner.internal/scan')).toThrow(/HTTPS/i);
        expect(assertSafeScannerEndpoint('https://scanner.example.com/scan')).toBe('https://scanner.example.com/scan');
      } finally {
        process.env.NODE_ENV = prevEnv;
      }
    });

    it('supports atomic Redis distributed rate limiting and fails closed when required without Redis (H-04)', async () => {
      const counters = new Map<string, number>();
      const fakeRedis: any = {
        isReady: true,
        isOpen: true,
        incr: jest.fn(async (k: string) => {
          const next = (counters.get(k) || 0) + 1;
          counters.set(k, next);
          return next;
        }),
        pExpire: jest.fn(async () => true),
        pTTL: jest.fn(async () => 60_000),
        decr: jest.fn(async () => 0),
        del: jest.fn(async () => 1),
        quit: jest.fn(async () => 'OK'),
      };

      const redisStore = new DistributedRateLimitStore({
        prefix: 'test:rl:',
        redisClient: fakeRedis,
      });
      redisStore.init({ windowMs: 60_000 } as any);

      const hit1 = await redisStore.increment('ip-1');
      const hit2 = await redisStore.increment('ip-1');
      expect(hit1.totalHits).toBe(1);
      expect(hit2.totalHits).toBe(2);
      expect(fakeRedis.pExpire).toHaveBeenCalledTimes(1);
      expect(redisStore.getPosture().mode).toBe('redis');

      const strictDisconnectedStore = new DistributedRateLimitStore({
        prefix: 'test:strict:',
        requireDistributed: true,
      });
      await expect(strictDisconnectedStore.increment('ip-2')).rejects.toThrow(/Distributed rate-limit/i);
    });

    it('fails closed in production when Clerk issuer is missing and guards JWKS URLs against SSRF (M-01)', async () => {
      expect(() => assertSafeClerkJwksUrl('http://clerk.example.com/.well-known/jwks.json')).toThrow(/HTTPS/i);
      expect(() => assertSafeClerkJwksUrl('https://169.254.169.254/latest/meta-data')).toThrow(/private|loopback/i);
      expect(() => assertSafeClerkJwksUrl('https://127.0.0.1/.well-known/jwks.json')).toThrow(/private|loopback/i);
      expect(assertSafeClerkJwksUrl('https://api.clerk.com/v1/jwks')).toBe('https://api.clerk.com/v1/jwks');

      const prevEnv = process.env.NODE_ENV;
      const prevPk = process.env.PUBLIC_CLERK_PUBLISHABLE_KEY;
      const prevPk2 = process.env.CLERK_PUBLISHABLE_KEY;
      try {
        process.env.NODE_ENV = 'production';
        delete process.env.CLERK_ISSUER;
        delete process.env.PUBLIC_CLERK_PUBLISHABLE_KEY;
        delete process.env.CLERK_PUBLISHABLE_KEY;

        const token = signToken({ sub: 'user_prod_missing_iss', email: 'u@example.com' });
        await expect(verifyClerkToken(token)).rejects.toThrow(/trust policy/i);
      } finally {
        process.env.NODE_ENV = prevEnv;
        if (prevPk !== undefined) process.env.PUBLIC_CLERK_PUBLISHABLE_KEY = prevPk;
        if (prevPk2 !== undefined) process.env.CLERK_PUBLISHABLE_KEY = prevPk2;
      }
    });

    it('strips localhost origins from CORS allowlist in production (M-03)', () => {
      const prodOrigins = buildAllowedCorsOrigins({
        NODE_ENV: 'production',
        CORS_ORIGIN: 'https://soma.vercel.app/, https://app.soma.edu',
      } as NodeJS.ProcessEnv);

      expect(prodOrigins).toEqual(['https://soma.vercel.app', 'https://app.soma.edu']);
      expect(prodOrigins).not.toContain('http://localhost:5173');
      expect(prodOrigins).not.toContain('http://127.0.0.1:5173');

      const devOrigins = buildAllowedCorsOrigins({
        NODE_ENV: 'development',
        FRONTEND_URL: 'http://localhost:5173',
      } as NodeJS.ProcessEnv);
      expect(devOrigins).toContain('http://localhost:5173');
      expect(devOrigins).toContain('http://127.0.0.1:3000');
    });

    it('sanitizes clerk_exam_sessions insert payload to schema columns only', async () => {
      let insertedRows: any[] = [];
      const fakeDb: any = {
        from: (table: string) => ({
          insert: (rows: any[]) => {
            expect(table).toBe('clerk_exam_sessions');
            insertedRows = rows;
            return {
              select: () => ({
                single: () => Promise.resolve({ data: { id: 'sess-clean-1', ...rows[0] }, error: null }),
              }),
            };
          },
        }),
      };

      const adapter = new ClerkSupabaseStoreAdapter(fakeDb);
      const submittedAt = '2026-12-09T23:29:37.000Z';
      await adapter.createSession({
        exam_id: 'exam-1',
        user_id: 'user_clerk_1',
        status: 'completed',
        started_at: submittedAt,
        submitted_at: submittedAt,
        total_questions: 10,
        correct_answers: 9,
        score: 90,
        score_percent: 90,
        answers: { q1: 'A' },
      });

      expect(insertedRows).toHaveLength(1);
      expect(insertedRows[0].completed_at).toBe(submittedAt);
      expect(insertedRows[0].correct_answers).toBeUndefined();
      expect(insertedRows[0].total_questions).toBeUndefined();
      expect(insertedRows[0].score).toBeUndefined();
      expect(insertedRows[0].score_percent).toBeUndefined();
      expect(insertedRows[0].submitted_at).toBeUndefined();
    });
  });
});
