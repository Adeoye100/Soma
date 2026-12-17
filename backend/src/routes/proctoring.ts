import { Router, Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import { asyncHandler } from '@/middleware/errorHandler';
import { AuthenticatedRequest } from '@/middleware/auth';
import { DistributedRateLimitStore } from '@/middleware/distributedRateLimit';
import {
  ProctoringService,
  ProctoringValidationError,
} from '@/modules/proctoring';
import { SupabaseProctoringStore } from '@/adapters/proctoring/supabase-proctoring.adapter';

const proctoringRateLimitStore = new DistributedRateLimitStore({ prefix: 'proctoring-rl:' });
const proctoringRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  store: proctoringRateLimitStore,
  keyGenerator: (req) => (req as AuthenticatedRequest).user?.id || req.ip || 'anonymous',
  message: {
    error: 'Too many proctoring requests. Please slow down and try again shortly.',
  },
});

function getUserId(req: Request, res: Response): string | null {
  const userId = (req as AuthenticatedRequest).user?.id;
  if (!userId) {
    res.status(401).json({ error: 'Authentication required' });
    return null;
  }
  return userId;
}

export function createProctoringRouter(service: ProctoringService): Router {
  const router = Router();
  router.use(proctoringRateLimiter);

  router.get(
    '/profile',
    asyncHandler(async (req: Request, res: Response) => {
      const userId = getUserId(req, res);
      if (!userId) return;
      const profile = await service.getProfile(userId);
      res.json(profile);
    })
  );

  router.put(
    '/profile',
    asyncHandler(async (req: Request, res: Response) => {
      const userId = getUserId(req, res);
      if (!userId) return;
      try {
        const profile = await service.enrollProfile(userId, {
          descriptor: req.body?.descriptor,
          consentAccepted: req.body?.consentAccepted === true,
        });
        res.json(profile);
      } catch (err) {
        if (err instanceof ProctoringValidationError) {
          res.status(400).json({ error: err.message });
          return;
        }
        throw err;
      }
    })
  );

  router.delete(
    '/profile',
    asyncHandler(async (req: Request, res: Response) => {
      const userId = getUserId(req, res);
      if (!userId) return;
      try {
        await service.deleteProfile(userId);
        res.json({ deleted: true });
      } catch {
        res.status(503).json({
          deleted: false,
          error: 'Could not delete face profile right now. Please try again shortly.',
        });
      }
    })
  );

  router.post(
    '/violations',
    asyncHandler(async (req: Request, res: Response) => {
      const userId = getUserId(req, res);
      if (!userId) return;
      try {
        const result = await service.logViolation(userId, {
          examSessionId: req.body?.examSessionId,
          violationType: req.body?.violationType,
          severity: req.body?.severity,
          reason: req.body?.reason,
          faceCount: req.body?.faceCount,
          durationSeconds: req.body?.durationSeconds,
        });
        res.status(201).json({ logged: true, ...result });
      } catch (err) {
        if (err instanceof ProctoringValidationError) {
          res.status(400).json({ error: err.message });
          return;
        }
        throw err;
      }
    })
  );

  // Backward-compatible alias for legacy callers posting { examSessionId, violations: string[] }
  router.post(
    '/log-violation',
    asyncHandler(async (req: Request, res: Response) => {
      const userId = getUserId(req, res);
      if (!userId) return;
      const examSessionId = req.body?.examSessionId;
      const violationsList = Array.isArray(req.body?.violations)
        ? req.body.violations
        : req.body?.violationType
          ? [req.body.violationType]
          : ['NO_FACE'];

      try {
        let lastResult = null;
        for (const rawType of violationsList.slice(0, 10)) {
          lastResult = await service.logViolation(userId, {
            examSessionId,
            violationType: String(rawType),
            severity: req.body?.severity,
            reason: req.body?.reason || String(rawType),
            faceCount: req.body?.face_count ?? req.body?.faceCount ?? 0,
            durationSeconds: req.body?.durationSeconds ?? 0,
          });
        }
        res.json({ logged: true, summary: lastResult?.summary ?? null });
      } catch (err) {
        if (err instanceof ProctoringValidationError) {
          res.status(400).json({ error: err.message });
          return;
        }
        throw err;
      }
    })
  );

  router.get(
    '/sessions/:examId/summary',
    asyncHandler(async (req: Request, res: Response) => {
      const userId = getUserId(req, res);
      if (!userId) return;
      try {
        const summary = await service.getSessionSummary(req.params.examId, userId);
        res.json(summary);
      } catch (err) {
        if (err instanceof ProctoringValidationError) {
          res.status(400).json({ error: err.message });
          return;
        }
        throw err;
      }
    })
  );

  router.post(
    '/credentials',
    asyncHandler(async (req: Request, res: Response) => {
      const userId = getUserId(req, res);
      if (!userId) return;
      try {
        const credential = await service.issueCredential(userId, {
          examSessionId: req.body?.examSessionId,
          examTitle: req.body?.examTitle,
          subject: req.body?.subject,
          scorePercentage: req.body?.scorePercentage,
          candidateLabel: req.body?.candidateLabel,
          proctoringChecks: req.body?.proctoringChecks,
        });
        res.status(201).json(credential);
      } catch (err) {
        if (err instanceof ProctoringValidationError) {
          res.status(400).json({ error: err.message });
          return;
        }
        throw err;
      }
    })
  );

  return router;
}

const publicCredentialRateLimitStore = new DistributedRateLimitStore({
  prefix: 'public-cred-rl:',
});
const publicCredentialRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  store: publicCredentialRateLimitStore,
  message: {
    error: 'Too many verification requests. Please try again shortly.',
  },
});

export function createPublicCredentialsRouter(service: ProctoringService): Router {
  const router = Router();
  router.use(publicCredentialRateLimiter);

  router.get(
    '/:shareId',
    asyncHandler(async (req: Request, res: Response) => {
      try {
        const credential = await service.getPublicCredential(req.params.shareId);
        if (!credential) {
          res.status(404).json({ error: 'Verification badge not found.' });
          return;
        }
        res.json(credential);
      } catch (err) {
        if (err instanceof ProctoringValidationError) {
          res.status(400).json({ error: err.message });
          return;
        }
        throw err;
      }
    })
  );

  return router;
}

const defaultProctoringService = new ProctoringService(new SupabaseProctoringStore());
export const proctoringRouter = createProctoringRouter(defaultProctoringService);
export const publicCredentialsRouter = createPublicCredentialsRouter(defaultProctoringService);
export default proctoringRouter;
