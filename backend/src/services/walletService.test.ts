import crypto from 'crypto';
import { WalletService } from './walletService';
import { TIER_DEFINITIONS } from './tierConfig';

describe('WalletService (Paystack + Stripe ledger & Solla/Metro/Astro auto-drop batteries)', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env.PAYSTACK_SECRET_KEY = 'sk_test_paystack_unit_secret';
    process.env.STRIPE_SECRET_KEY = 'sk_test_stripe_unit_secret';
    process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test_stripe_unit_secret';
    process.env.WALLET_USD_TO_NGN_RATE = '1500';
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it('verifies Paystack HMAC-SHA512 webhook idempotently and rejects tampered signatures', async () => {
    const wallet = new WalletService({ useRemoteDb: false });
    const payload = JSON.stringify({
      event: 'charge.success',
      data: {
        status: 'success',
        reference: 'soma_paystack_ref_001',
        amount: 100_000, // NGN 1,000
        currency: 'NGN',
        metadata: { userId: 'user_pay_1' },
      },
    });
    const rawBody = Buffer.from(payload, 'utf8');
    const validSig = crypto
      .createHmac('sha512', process.env.PAYSTACK_SECRET_KEY!)
      .update(rawBody)
      .digest('hex');

    // Tampered signature rejected
    const bad = await wallet.handleWebhook('paystack', rawBody, 'invalid_sig');
    expect(bad.accepted).toBe(false);

    // First valid webhook credits NGN 1,000
    const first = await wallet.handleWebhook('paystack', rawBody, validSig);
    expect(first.accepted).toBe(true);
    expect(first.credited).toBe(true);
    expect(first.balanceKobo).toBe(100_000);

    // Duplicate webhook replay is idempotent (never double-credits)
    const replay = await wallet.handleWebhook('paystack', rawBody, validSig);
    expect(replay.accepted).toBe(true);
    expect(replay.credited).toBe(false);
    expect(replay.balanceKobo).toBe(100_000);
  });

  it('verifies Stripe HMAC-SHA256 webhook and converts USD cents into wallet balance', async () => {
    const wallet = new WalletService({ useRemoteDb: false });
    const payload = JSON.stringify({
      type: 'checkout.session.completed',
      data: {
        object: {
          id: 'cs_test_123',
          payment_status: 'paid',
          amount_total: 500, // $5.00 USD
          currency: 'usd',
          metadata: { userId: 'user_stripe_1', reference: 'soma_stripe_ref_001' },
        },
      },
    });
    const rawBody = Buffer.from(payload, 'utf8');
    const ts = '1797857746';
    const v1 = crypto
      .createHmac('sha256', process.env.STRIPE_WEBHOOK_SECRET!)
      .update(`${ts}.${payload}`)
      .digest('hex');

    const res = await wallet.handleWebhook('stripe', rawBody, `t=${ts},v1=${v1}`);
    expect(res.accepted).toBe(true);
    expect(res.credited).toBe(true);
    expect(res.balanceKobo).toBe(750_000); // $5 * 1500 NGN = NGN 7,500
  });

  it('activates Solla (+3, 150 MB), Metro (+6, 250 MB, Private), Astro (+9, 300 MB, 15 docs) and drops back to Free on final exam', async () => {
    const wallet = new WalletService({ useRemoteDb: false });

    // Insufficient balance fails cleanly
    const failed = await wallet.purchaseTier('user_tier_1', 'metro');
    expect(failed.success).toBe(false);

    // Deposit NGN 3,000 and activate Solla (+3)
    await wallet.creditWalletDeposit({
      userId: 'user_tier_1',
      amountKobo: 300_000,
      provider: 'paystack',
      reference: 'dep_1',
    });

    const solla = await wallet.purchaseTier('user_tier_1', 'solla');
    expect(solla.success).toBe(true);
    expect(solla.tier.activeTier).toBe('solla');
    expect(solla.tier.bonusExamsRemaining).toBe(3);
    expect(solla.tier.maxFileSizeMb).toBe(150);
    expect(solla.tier.maxMaterials).toBe(6);
    expect(solla.tier.privateExamsEnabled).toBe(false);

    // Consume 1, 2, then rollback 2nd, then consume 2 & 3 -> drops back to Free!
    const c1 = await wallet.reserveTierBatterySlot('user_tier_1');
    expect(c1.consumed).toBe(true);
    expect(c1.droppedToFree).toBe(false);
    expect(c1.tierAfter.bonusExamsRemaining).toBe(2);

    const c2 = await wallet.reserveTierBatterySlot('user_tier_1');
    await c2.rollback();
    expect((await wallet.getTierState('user_tier_1')).bonusExamsRemaining).toBe(2);

    await wallet.reserveTierBatterySlot('user_tier_1');
    const finalConsume = await wallet.reserveTierBatterySlot('user_tier_1');
    expect(finalConsume.consumed).toBe(true);
    expect(finalConsume.droppedToFree).toBe(true);
    expect(finalConsume.tierAfter.activeTier).toBe('free');
    expect(finalConsume.tierAfter.maxFileSizeMb).toBe(50);
    expect(finalConsume.tierAfter.maxMaterials).toBe(3);
    expect(finalConsume.tierAfter.privateExamsEnabled).toBe(false);

    // Activate Metro (Pro) -> unlocks Private Exams & 250 MB
    const metro = await wallet.purchaseTier('user_tier_1', 'metro');
    expect(metro.success).toBe(true);
    expect(metro.tier.bonusExamsRemaining).toBe(6);
    expect(metro.tier.maxFileSizeMb).toBe(250);
    expect(metro.tier.privateExamsEnabled).toBe(true);

    // Check Astro specs directly
    expect(TIER_DEFINITIONS.astro.bonusExams).toBe(9);
    expect(TIER_DEFINITIONS.astro.maxFileSizeMb).toBe(300);
    expect(TIER_DEFINITIONS.astro.maxMaterials).toBe(15);
    expect(TIER_DEFINITIONS.astro.privateExamsEnabled).toBe(true);
  });
});
