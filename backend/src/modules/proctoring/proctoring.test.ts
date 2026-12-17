import express from 'express';
import request from 'supertest';
import { InMemoryProctoringStore } from '@/adapters/proctoring/in-memory-proctoring.adapter';
import { ProctoringService } from '@/modules/proctoring';
import { createProctoringRouter, createPublicCredentialsRouter } from '@/routes/proctoring';

function makeDescriptor(seed = 0.125): number[] {
  return Array.from({ length: 128 }, (_, i) => Number((((i % 10) * 0.05) + seed).toFixed(4)));
}

describe('ProctoringService seam', () => {
  it('requires explicit user consent before storing a face descriptor', async () => {
    const store = new InMemoryProctoringStore();
    const service = new ProctoringService(store);

    await expect(
      service.enrollProfile('user_alice', {
        descriptor: makeDescriptor(),
        consentAccepted: false,
      })
    ).rejects.toThrow(/consent/i);
  });

  it('rejects malformed or non-128-dimension face descriptors', async () => {
    const store = new InMemoryProctoringStore();
    const service = new ProctoringService(store);

    await expect(
      service.enrollProfile('user_alice', {
        descriptor: [0.1, 0.2, 0.3],
        consentAccepted: true,
      })
    ).rejects.toThrow(/128/i);

    const badDescriptor = makeDescriptor();
    badDescriptor[10] = Number.NaN;
    await expect(
      service.enrollProfile('user_alice', {
        descriptor: badDescriptor,
        consentAccepted: true,
      })
    ).rejects.toThrow(/finite/i);
  });

  it('enrolls, reads, isolates by owner, and deletes biometric face profiles', async () => {
    const store = new InMemoryProctoringStore();
    const service = new ProctoringService(store);
    const descriptor = makeDescriptor(0.2);

    const saved = await service.enrollProfile('user_alice', {
      descriptor,
      consentAccepted: true,
    });

    expect(saved.enrolled).toBe(true);
    expect(saved.descriptor).toHaveLength(128);
    expect(saved.consentAcceptedAt).toBeTruthy();

    const aliceProfile = await service.getProfile('user_alice');
    expect(aliceProfile.enrolled).toBe(true);
    expect(aliceProfile.descriptor).toEqual(descriptor);

    // Owner isolation: Bob cannot see Alice's profile
    const bobProfile = await service.getProfile('user_bob');
    expect(bobProfile.enrolled).toBe(false);
    expect(bobProfile.descriptor).toBeNull();

    await service.deleteProfile('user_alice');
    const afterDelete = await service.getProfile('user_alice');
    expect(afterDelete.enrolled).toBe(false);
    expect(afterDelete.descriptor).toBeNull();
  });

  it('logs violations, computes server-authoritative integrity score, and scopes summaries by user', async () => {
    const store = new InMemoryProctoringStore();
    const service = new ProctoringService(store);

    await service.logViolation('user_alice', {
      examSessionId: 'exam-101',
      violationType: 'TAB_SWITCH',
      severity: 'medium',
      reason: 'Switched browser tab during exam',
      durationSeconds: 4,
    });

    await service.logViolation('user_alice', {
      examSessionId: 'exam-101',
      violationType: 'FACE_MISMATCH',
      severity: 'high',
      reason: 'Live face did not match enrolled profile',
      durationSeconds: 10,
    });

    await service.logViolation('user_alice', {
      examSessionId: 'exam-101',
      violationType: 'PROCTORING_DISABLED',
      severity: 'medium',
      reason: 'Student turned off proctoring mid-session',
      durationSeconds: 0,
    });

    const summary = await service.getSessionSummary('exam-101', 'user_alice');
    expect(summary.totalViolations).toBe(3);
    expect(summary.proctoringDisabledMidSession).toBe(true);
    // TAB_SWITCH (-8), FACE_MISMATCH (-20), PROCTORING_DISABLED (-15) => 57
    expect(summary.integrityScore).toBe(57);
    expect(summary.flagged).toBe(true);
    expect(summary.violations.map((v) => v.violationType)).toEqual([
      'TAB_SWITCH',
      'FACE_MISMATCH',
      'PROCTORING_DISABLED',
    ]);

    // Owner isolation: Bob sees zero violations for Alice's exam
    const bobSummary = await service.getSessionSummary('exam-101', 'user_bob');
    expect(bobSummary.totalViolations).toBe(0);
    expect(bobSummary.integrityScore).toBe(100);
    expect(bobSummary.flagged).toBe(false);
  });
});

describe('Proctoring HTTP routes seam', () => {
  function buildApp(userId?: string) {
    const store = new InMemoryProctoringStore();
    const service = new ProctoringService(store);
    const app = express();
    app.use(express.json());
    app.use((req: any, _res, next) => {
      if (userId) req.user = { id: userId };
      next();
    });
    app.use('/api/proctoring', createProctoringRouter(service));
    return app;
  }

  it('rejects unauthenticated requests with 401', async () => {
    const app = buildApp(undefined);
    const res = await request(app).get('/api/proctoring/profile');
    expect(res.status).toBe(401);
  });

  it('supports profile enrollment, retrieval, deletion, violation logging, and session summary', async () => {
    const app = buildApp('user_clerk_42');
    const descriptor = makeDescriptor(0.1);

    const enrollRes = await request(app)
      .put('/api/proctoring/profile')
      .send({ descriptor, consentAccepted: true });
    expect(enrollRes.status).toBe(200);
    expect(enrollRes.body.enrolled).toBe(true);

    const getRes = await request(app).get('/api/proctoring/profile');
    expect(getRes.status).toBe(200);
    expect(getRes.body.descriptor).toHaveLength(128);

    const logRes = await request(app)
      .post('/api/proctoring/violations')
      .send({
        examSessionId: 'exam-abc',
        violationType: 'MULTIPLE_FACES',
        severity: 'high',
        reason: 'Two faces detected in frame',
        faceCount: 2,
      });
    expect(logRes.status).toBe(201);
    expect(logRes.body.summary.integrityScore).toBe(80);

    // Backward-compatible legacy alias
    const legacyRes = await request(app)
      .post('/api/proctoring/log-violation')
      .send({
        examSessionId: 'exam-abc',
        violations: ['NO_FACE'],
        face_count: 0,
      });
    expect(legacyRes.status).toBe(200);
    expect(legacyRes.body.logged).toBe(true);

    const summaryRes = await request(app).get('/api/proctoring/sessions/exam-abc/summary');
    expect(summaryRes.status).toBe(200);
    expect(summaryRes.body.totalViolations).toBe(2);
    expect(summaryRes.body.integrityScore).toBeLessThan(80);

    const deleteRes = await request(app).delete('/api/proctoring/profile');
    expect(deleteRes.status).toBe(200);
    expect(deleteRes.body.deleted).toBe(true);
  });

  it('ignores client-forged low severity on high-severity violations and returns 503 when profile delete fails (SEC-007)', async () => {
    const store = new InMemoryProctoringStore();
    jest.spyOn(store, 'deleteFaceProfile').mockRejectedValueOnce(new Error('DB write error'));
    const service = new ProctoringService(store);
    const app = express();
    app.use(express.json());
    app.use((req: any, _res, next) => {
      req.user = { id: 'user_sec007' };
      next();
    });
    app.use('/api/proctoring', createProctoringRouter(service));

    const logRes = await request(app)
      .post('/api/proctoring/violations')
      .send({
        examSessionId: 'exam-sec007',
        violationType: 'FACE_MISMATCH',
        severity: 'low', // Attempted client downgrade
        reason: 'Face mismatch',
      });

    expect(logRes.status).toBe(201);
    expect(logRes.body.violation.severity).toBe('high');
    expect(logRes.body.summary.highSeverityCount).toBe(1);

    const deleteRes = await request(app).delete('/api/proctoring/profile');
    expect(deleteRes.status).toBe(503);
    expect(deleteRes.body.deleted).toBe(false);
  });

  it('logs AUDIO_ANOMALY and DEVTOOLS_SHORTCUT, mints signed shareable credentials, and serves public badge without leaking userId', async () => {
    const store = new InMemoryProctoringStore();
    const service = new ProctoringService(store);
    const app = express();
    app.use(express.json());
    app.use('/api/credentials', createPublicCredentialsRouter(service));
    app.use((req: any, _res, next) => {
      req.user = { id: 'user_cred_owner' };
      next();
    });
    app.use('/api/proctoring', createProctoringRouter(service));

    const audioRes = await request(app)
      .post('/api/proctoring/violations')
      .send({
        examSessionId: 'exam-cred-1',
        violationType: 'AUDIO_ANOMALY',
        reason: 'Sustained voice detected',
      });
    expect(audioRes.status).toBe(201);
    expect(audioRes.body.violation.severity).toBe('medium');

    const devtoolsRes = await request(app)
      .post('/api/proctoring/violations')
      .send({
        examSessionId: 'exam-cred-1',
        violationType: 'DEVTOOLS_SHORTCUT',
        reason: 'Blocked DevTools shortcut',
      });
    expect(devtoolsRes.status).toBe(201);
    expect(devtoolsRes.body.violation.severity).toBe('medium');

    const issueRes = await request(app)
      .post('/api/proctoring/credentials')
      .send({
        examSessionId: 'exam-cred-1',
        examTitle: 'Algorithms Midterm',
        subject: 'Algorithms',
        scorePercentage: 91,
        candidateLabel: 'Ada L.',
        proctoringChecks: {
          webcamVerified: true,
          microphoneVerified: true,
          networkVerified: true,
          faceVerified: true,
          lockdownEnabled: true,
          gazeTrackingEnabled: true,
          audioTrackingEnabled: true,
          ephemeralAutoDeleted: true,
        },
      });

    expect(issueRes.status).toBe(201);
    expect(issueRes.body.shareId).toMatch(/^cred_[a-f0-9]{24}$/);
    expect(issueRes.body.verified).toBe(true);
    expect(issueRes.body.badgeStatus).toBe('VERIFIED_PROCTORED');
    expect(issueRes.body.integrityScore).toBe(82); // 100 - 8 (audio) - 10 (devtools)
    expect(issueRes.body.invitePath).toContain('/login?invite=');
    expect(issueRes.body.userId).toBeUndefined();

    // Public verification lookup succeeds without auth and leaks no userId
    const publicRes = await request(app).get(`/api/credentials/${issueRes.body.shareId}`);
    expect(publicRes.status).toBe(200);
    expect(publicRes.body.verified).toBe(true);
    expect(publicRes.body.examTitle).toBe('Algorithms Midterm');
    expect(publicRes.body.userId).toBeUndefined();

    // Rejects malformed share IDs
    const badRes = await request(app).get('/api/credentials/not-a-valid-id');
    expect(badRes.status).toBe(400);
  });
});
