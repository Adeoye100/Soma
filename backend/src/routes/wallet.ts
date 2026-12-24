import { Router, Request, Response } from 'express';
import { asyncHandler } from '@/middleware/errorHandler';
import { authMiddleware, AuthenticatedRequest } from '@/middleware/auth';
import { walletService } from '@/services/walletService';
import { isPaidTierId } from '@/services/tierConfig';
import { logger } from '@/shared/utils/logger';

const router = Router();

/**
 * @route   GET /api/wallet
 * @desc    Return user's Somma Wallet balance, active tier battery, tier catalog, and ledger history
 * @access  Private
 */
router.get(
  '/',
  authMiddleware,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ error: 'Sign in required', message: 'Please sign in to continue.' });
    }
    const summary = await walletService.getWalletSummary(userId);
    return res.status(200).json({ success: true, wallet: summary });
  })
);

/**
 * @route   POST /api/wallet/deposit/init
 * @desc    Initialize a Paystack (NGN card-free) or Stripe (USD $5+) wallet deposit checkout
 * @access  Private
 */
router.post(
  '/deposit/init',
  authMiddleware,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const user = req.user;
    if (!user?.id) {
      return res.status(401).json({ error: 'Sign in required', message: 'Please sign in to continue.' });
    }

    const provider = req.body?.provider === 'stripe' ? 'stripe' : 'paystack';
    const frontendBase = (process.env.FRONTEND_URL || 'https://soma-study-partner.vercel.app').replace(/\/+$/, '');
    const callbackUrl = `${frontendBase}/dashboard`;

    const init = await walletService.initializeDeposit({
      userId: user.id,
      email: user.email || `${user.id}@somma.app`,
      provider,
      amountNgn: req.body?.amountNgn,
      amountUsdCents: req.body?.amountUsdCents,
      callbackUrl,
    });

    return res.status(200).json({ success: true, deposit: init });
  })
);

/**
 * @route   POST /api/wallet/upgrade
 * @desc    Purchase a Solla (+3), Metro (+6 + Private), or Astro (+9 + 300 MB / 15 docs) battery pack from wallet balance
 * @access  Private
 */
router.post(
  '/upgrade',
  authMiddleware,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ error: 'Sign in required', message: 'Please sign in to continue.' });
    }

    const tierId = req.body?.tier;
    if (!isPaidTierId(tierId)) {
      return res.status(400).json({
        error: 'Invalid tier',
        message: 'Choose Solla (Plus), Metro (Pro), or Astro (Max).',
      });
    }

    const result = await walletService.purchaseTier(userId, tierId);
    if (!result.success) {
      return res.status(402).json({
        error: 'Insufficient wallet balance',
        code: 'INSUFFICIENT_WALLET_BALANCE',
        message: 'Deposit funds into your Somma Wallet first to activate this tier pack.',
        balanceKobo: result.balanceKobo,
        balanceNgn: Math.floor(result.balanceKobo / 100),
      });
    }

    return res.status(200).json({
      success: true,
      message: `${result.tier.codename} battery pack activated.`,
      balanceKobo: result.balanceKobo,
      balanceNgn: Math.floor(result.balanceKobo / 100),
      tier: result.tier,
    });
  })
);

/**
 * @route   POST /api/wallet/webhook/paystack
 * @desc    Paystack HMAC-SHA512 verified deposit webhook (idempotent)
 * @access  Public (signature-verified)
 */
router.post(
  '/webhook/paystack',
  asyncHandler(async (req: Request, res: Response) => {
    const rawBody = Buffer.isBuffer((req as any).rawBody)
      ? ((req as any).rawBody as Buffer)
      : Buffer.from(JSON.stringify(req.body || {}), 'utf8');
    const signature = typeof req.headers['x-paystack-signature'] === 'string'
      ? req.headers['x-paystack-signature']
      : undefined;

    const outcome = await walletService.handleWebhook('paystack', rawBody, signature);
    if (!outcome.accepted) {
      logger.warn('[wallet/webhook/paystack] Invalid or ignored webhook signature');
      return res.status(401).json({ error: 'Invalid webhook signature' });
    }

    return res.status(200).json({ received: true, credited: outcome.credited });
  })
);

/**
 * @route   POST /api/wallet/webhook/stripe
 * @desc    Stripe HMAC-SHA256 verified Checkout Session webhook (idempotent)
 * @access  Public (signature-verified)
 */
router.post(
  '/webhook/stripe',
  asyncHandler(async (req: Request, res: Response) => {
    const rawBody = Buffer.isBuffer((req as any).rawBody)
      ? ((req as any).rawBody as Buffer)
      : Buffer.from(JSON.stringify(req.body || {}), 'utf8');
    const signature = typeof req.headers['stripe-signature'] === 'string'
      ? req.headers['stripe-signature']
      : undefined;

    const outcome = await walletService.handleWebhook('stripe', rawBody, signature);
    if (!outcome.accepted) {
      logger.warn('[wallet/webhook/stripe] Invalid or ignored webhook signature');
      return res.status(401).json({ error: 'Invalid webhook signature' });
    }

    return res.status(200).json({ received: true, credited: outcome.credited });
  })
);

export default router;
