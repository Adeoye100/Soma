/**
 * index.ts — HTTP server entrypoint and composition root.
 *
 * D1 fix: mounts all routes (auth, exam, material, result, feedback,
 *         leaderboard, user, documents).
 * C0 fix: removes the blocking automation framework init and Redis init
 *         that prevented boot. Redis is still used lazily by BullMQ/CacheService
 *         but is no longer required for the server to start.
 * D2 fix: @/ aliases are resolved at build time by tsc-alias; tsconfig-paths
 *         handles dev. No runtime path rewriting needed here.
 */
import express, { Express, Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import rateLimit from 'express-rate-limit';
import compression from 'compression';
import dotenv from 'dotenv';

dotenv.config();

import { logger } from '@/shared/utils/logger';
import { errorHandler } from '@/middleware/errorHandler';
import { authMiddleware } from '@/middleware/auth';
import { validateConfig, buildAllowedCorsOrigins, normalizeOrigin, getActiveMalwareScanEngine } from '@/config';
import { globalRateLimitStore } from '@/middleware/distributedRateLimit';

// ── Routes ────────────────────────────────────────────────────────────────────
import examRouter        from '@/routes/exam';
import materialRouter    from '@/routes/material';
import resultRouter      from '@/routes/result';
import leaderboardRouter from '@/routes/leaderboard';
import userRouter        from '@/routes/user';
import documentsRouter   from '@/routes/documents-free';
import marketplaceRouter from '@/routes/marketplace';
import walletRouter      from '@/routes/wallet';
import proctoringRouter, { publicCredentialsRouter } from '@/routes/proctoring';
import healthRouter      from '@/routes/health';

// ── App ───────────────────────────────────────────────────────────────────────

const app: Express = express();
// Trust first reverse-proxy hop (Render / cloud load balancer) so X-Forwarded-For works with express-rate-limit
app.set('trust proxy', 1);
const PORT = process.env.PORT || 3000;

// ── Security middleware ───────────────────────────────────────────────────────

app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc:  ["'self'"],
        styleSrc:    ["'self'", "'unsafe-inline'"],
        fontSrc:     ["'self'"],
        scriptSrc:   ["'self'"],
        imgSrc:      ["'self'", 'data:', 'blob:', 'https://*.supabase.co', 'https://api.dicebear.com'],
        connectSrc:  ["'self'", 'https://*.supabase.co'],
      },
    },
    hsts: { maxAge: 31536000, includeSubDomains: true, preload: true },
  })
);

// ── CORS ──────────────────────────────────────────────────────────────────────

const corsOptions: cors.CorsOptions = {
  origin(origin, callback) {
    const allowed = buildAllowedCorsOrigins();
    const normalized = origin ? normalizeOrigin(origin) : '';
    if (!origin || allowed.includes(normalized)) return callback(null, true);
    logger.warn(`[CORS] Blocked origin: ${origin}`);
    callback(new Error('Not allowed by CORS'));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'Accept', 'Origin', 'X-Somma-Device'],
  exposedHeaders: ['X-RateLimit-Limit', 'X-RateLimit-Remaining', 'X-RateLimit-Reset'],
  maxAge: 600,
  optionsSuccessStatus: 204,
};

app.use(cors(corsOptions));
app.options('*', cors(corsOptions));

// ── Global rate limit ─────────────────────────────────────────────────────────
// Key authenticated learners by a hash of their bearer subject so students on shared
// campus Wi-Fi NAT do not exhaust each other's rate-limit bucket.
function deriveRateLimitKey(req: Request): string {
  const auth = req.headers.authorization;
  if (auth && auth.startsWith('Bearer ')) {
    const token = auth.slice(7).trim();
    const parts = token.split('.');
    if (parts.length === 3) {
      try {
        const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
        if (typeof payload?.sub === 'string' && payload.sub.length > 0) {
          return `sub:${crypto.createHash('sha256').update(payload.sub).digest('hex').slice(0, 24)}`;
        }
      } catch {
        // Fall through to IP keying for malformed tokens
      }
    }
  }
  return `ip:${req.ip || 'unknown'}`;
}

app.use(
  rateLimit({
    windowMs: 15 * 60 * 1000,
    max: (req) => (req.headers.authorization?.startsWith('Bearer ') ? 180 : 100),
    keyGenerator: deriveRateLimitKey,
    standardHeaders: true,
    legacyHeaders: false,
    store: globalRateLimitStore,
    skip: req => req.path === '/health' || req.path === '/api/health' || req.path === '/api/documents/health',
  })
);

// ── Body / compression / logging ─────────────────────────────────────────────
// Tight 2 MB global body limit prevents memory exhaustion; /api/exam/generate mounts a 10 MB route-specific limit.
app.use('/api/exam/generate', express.json({ limit: '10mb' }));
app.use(
  '/api/wallet/webhook',
  express.json({
    limit: '1mb',
    verify: (req, _res, buf) => {
      (req as any).rawBody = buf;
    },
  })
);
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true, limit: '2mb' }));
app.use(compression());
app.use(morgan('combined', { stream: { write: msg => logger.info(msg.trim()) } }));

// ── Debug request logger ──────────────────────────────────────────────────────

app.use((req: Request, _res: Response, next: NextFunction) => {
  logger.debug(`${req.method} ${req.path}`, { origin: req.headers.origin });
  next();
});

// ── Health checks (no auth, minimal public liveness only) ────────────────────

app.get('/health', (_req: Request, res: Response) =>
  res.json({
    status: 'healthy',
    timestamp: new Date().toISOString(),
  })
);

app.use('/api/health', healthRouter);

// ── API routes ────────────────────────────────────────────────────────────────

// Authentication is handled exclusively by Clerk. Legacy auth endpoint unmounted.
app.use('/api/exam',        examRouter);        // authMiddleware applied per-route inside
app.use('/api/material',    authMiddleware, materialRouter);
app.use('/api/result',      authMiddleware, resultRouter);
app.use('/api/leaderboard', leaderboardRouter);
app.use('/api/user',        authMiddleware, userRouter);
app.use('/api/documents',   documentsRouter);   // authMiddleware applied per-route inside
app.use('/api/marketplace', authMiddleware, marketplaceRouter);
app.use('/api/wallet',      walletRouter);      // authMiddleware applied per-route inside; webhooks use HMAC verification
app.use('/api/proctoring',  authMiddleware, proctoringRouter);
app.use('/api/credentials', publicCredentialsRouter);

// ── 404 ───────────────────────────────────────────────────────────────────────

app.use((req: Request, res: Response) => {
  logger.warn(`[404] ${req.method} ${req.path}`);
  res.status(404).json({ error: 'Not found', path: req.path, method: req.method, timestamp: new Date().toISOString() });
});

// ── Error handler ─────────────────────────────────────────────────────────────

app.use(errorHandler);

// ── Start server ──────────────────────────────────────────────────────────────

function start(): void {
  const validEnvs = new Set(['development', 'test', 'production']);
  const rawNodeEnv = process.env.NODE_ENV?.trim();
  const isStrictProd = !rawNodeEnv || rawNodeEnv === 'production' || !validEnvs.has(rawNodeEnv);

  try {
    validateConfig();
  } catch (err: any) {
    if (isStrictProd) {
      logger.error(`[config] Fatal configuration error (failing closed): ${err.message}`);
      process.exit(1);
    }
    logger.warn(`[config] ${err.message} (starting anyway in ${rawNodeEnv} mode)`);
  }

  const server = app.listen(PORT, () => {
    logger.info(`Somma backend running on port ${PORT}`);
    logger.info(`Environment: ${process.env.NODE_ENV ?? 'development'}`);
    logger.info('Mounted: /api/exam · /api/material · /api/result · /api/leaderboard · /api/user · /api/documents');
    logger.info('Health: GET /health · GET /api/health');

    if (isStrictProd) {
      const corsAllowlist = buildAllowedCorsOrigins();
      const scanEngine = getActiveMalwareScanEngine();
      const rateLimitPosture = globalRateLimitStore.getPosture();
      if (corsAllowlist.length === 0) {
        logger.warn('[security] Production CORS allowlist is empty. Set CORS_ORIGIN or FRONTEND_URL.');
      }
      if (scanEngine === 'signature-heuristics') {
        logger.warn('[security] Upload scanning is running in signature-heuristics mode. Configure MALWARE_SCAN_ENDPOINT or STRICT_CLAMAV_SCAN=true for full antivirus scanning.');
      }
      if (!rateLimitPosture.redisEnabled) {
        logger.warn('[security] Rate limiting is running in memory-single-instance mode (REDIS_ENABLED=false). Enable Redis before scaling beyond 1 instance.');
      }
    }
  });

  const shutdown = (signal: string) => {
    logger.info(`${signal} received - closing server`);
    void globalRateLimitStore.shutdown();
    server.close(() => { logger.info('Server closed'); process.exit(0); });
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT',  () => shutdown('SIGINT'));
  process.on('uncaughtException',  err  => { logger.error('Uncaught exception', err);  process.exit(1); });
  process.on('unhandledRejection', reason => { logger.error('Unhandled rejection', { reason }); });
}

start();

export default app;
