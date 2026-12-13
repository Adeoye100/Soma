import { Router } from 'express';
import { asyncHandler } from '@/middleware/errorHandler';
import { authMiddleware, AuthenticatedRequest } from '@/middleware/auth';
import { dailyExamLimitService } from '@/services/dailyExamLimitService';
import { getServiceStatus } from '@/services/geminiService';
import { getActiveMalwareScanEngine } from '@/config';
import { globalRateLimitStore } from '@/middleware/distributedRateLimit';
import { getThrottlingHealth } from '@/middleware/requestThrottling';
import { resolveClerkTrustPolicy } from '@/services/clerkAuthVerifier';
import { logger } from '@/shared/utils/logger';

const router = Router();

/**
 * @route   GET /api/health
 * @desc    Minimal public liveness check
 * @access  Public
 */
router.get('/', asyncHandler(async (_req, res) => {
  res.json({
    status: 'healthy',
    timestamp: new Date().toISOString(),
  });
}));

/**
 * @route   GET /api/health/detailed
 * @desc    Protected operational diagnostics (admin-only, never exposes API key prefixes)
 * @access  Private (Admin)
 */
router.get('/detailed', authMiddleware, asyncHandler(async (req: AuthenticatedRequest, res) => {
  if (!dailyExamLimitService.isExemptUser(req.user)) {
    res.status(403).json({
      error: 'Access denied',
      message: 'You do not have permission to view detailed diagnostics.',
    });
    return;
  }

  try {
    const aiStatus = getServiceStatus();

    const healthData = {
      status: 'healthy',
      timestamp: new Date().toISOString(),
      uptime: Math.round(process.uptime()),
      memory: {
        usedMb: Math.round(process.memoryUsage().heapUsed / 1024 / 1024 * 100) / 100,
        totalMb: Math.round(process.memoryUsage().heapTotal / 1024 / 1024 * 100) / 100,
        rssMb: Math.round(process.memoryUsage().rss / 1024 / 1024 * 100) / 100,
      },
      services: {
        ai: {
          configured: aiStatus.configured,
          keyCount: aiStatus.keyCount,
        },
        security: {
          malwareScanEngine: getActiveMalwareScanEngine(),
          requireFullMalwareScan: process.env.REQUIRE_FULL_MALWARE_SCAN === 'true',
          rateLimit: globalRateLimitStore.getPosture(),
          throttling: getThrottlingHealth(),
          clerkIssuerConfigured: Boolean(resolveClerkTrustPolicy().expectedIssuer),
          clerkAudienceConfigured: Boolean(resolveClerkTrustPolicy().expectedAudience),
        },
      },
    };

    res.json(healthData);
  } catch (error: any) {
    logger.error('[health/detailed] Health check error', {
      message: error?.message,
      stack: error?.stack,
    });
    res.status(503).json({
      status: 'unhealthy',
      timestamp: new Date().toISOString(),
      error: 'Service unavailable',
      message: 'One or more services are not responding right now.',
    });
  }
}));

/**
 * @route   GET /api/health/ready
 * @desc    Readiness probe
 * @access  Public
 */
router.get('/ready', asyncHandler(async (_req, res) => {
  res.json({
    ready: true,
    timestamp: new Date().toISOString(),
  });
}));

/**
 * @route   GET /api/health/live
 * @desc    Liveness probe
 * @access  Public
 */
router.get('/live', asyncHandler(async (_req, res) => {
  res.json({
    alive: true,
    timestamp: new Date().toISOString(),
  });
}));

export default router;