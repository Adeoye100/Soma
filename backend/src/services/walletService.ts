import crypto from 'crypto';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { config } from '@/config';
import { logger } from '@/shared/utils/logger';
import {
  DepositInitOutput,
  PaymentProviderAdapter,
  PaymentProviderName,
} from '@/seams/payment-provider';
import {
  PaystackPaymentAdapter,
  StripePaymentAdapter,
} from '@/adapters/payment/paymentProviders';
import {
  getTierDefinition,
  isPaidTierId,
  PaidTierId,
  TIER_DEFINITIONS,
  TierDefinition,
  TierId,
} from '@/services/tierConfig';

export interface WalletTransactionRecord {
  id: string;
  userId: string;
  txType: 'deposit' | 'tier_purchase' | 'refund';
  amountKobo: number;
  balanceAfterKobo: number;
  provider: string;
  providerReference: string;
  metadata?: Record<string, unknown>;
  createdAt: string;
}

export interface UserTierBatteryState {
  activeTier: TierId;
  tierName: string;
  codename: string;
  bonusExamsRemaining: number;
  bonusExamsGranted: number;
  maxFileSizeMb: number;
  maxMaterials: number;
  maxOcrPages: number;
  privateExamsEnabled: boolean;
  spacedDrillEnabled: boolean;
  autoFlashcardsEnabled: boolean;
  credibilityExportEnabled: boolean;
}

export interface WalletSummary {
  currency: 'NGN';
  balanceKobo: number;
  balanceNgn: number;
  tier: UserTierBatteryState;
  availableTiers: TierDefinition[];
  providers: Array<{
    name: PaymentProviderName;
    currency: 'NGN' | 'USD';
    channelsLabel: string;
    configured: boolean;
  }>;
  recentTransactions: WalletTransactionRecord[];
}

export interface TierBatteryReservation {
  consumed: boolean;
  droppedToFree: boolean;
  tierBefore: UserTierBatteryState;
  tierAfter: UserTierBatteryState;
  rollback: () => Promise<void>;
}

const MIN_DEPOSIT_NGN = 500;
const MIN_DEPOSIT_USD_CENTS = 500; // $5 minimum on Stripe so $0.30 fixed fee stays <= 9%

function makeFreeTierState(): UserTierBatteryState {
  const def = TIER_DEFINITIONS.free;
  return {
    activeTier: 'free',
    tierName: def.name,
    codename: def.codename,
    bonusExamsRemaining: 0,
    bonusExamsGranted: 0,
    maxFileSizeMb: def.maxFileSizeMb,
    maxMaterials: def.maxMaterials,
    maxOcrPages: def.maxOcrPages,
    privateExamsEnabled: false,
    spacedDrillEnabled: false,
    autoFlashcardsEnabled: false,
    credibilityExportEnabled: false,
  };
}

function hydrateTierState(row?: {
  active_tier?: string;
  bonus_exams_remaining?: number;
  bonus_exams_granted?: number;
  max_file_size_mb?: number;
  max_materials?: number;
  max_ocr_pages?: number;
  private_exams_enabled?: boolean;
} | null): UserTierBatteryState {
  if (!row || !row.active_tier || row.active_tier === 'free' || (Number(row.bonus_exams_remaining) || 0) <= 0) {
    return makeFreeTierState();
  }
  const def = getTierDefinition(row.active_tier);
  return {
    activeTier: def.id,
    tierName: def.name,
    codename: def.codename,
    bonusExamsRemaining: Math.max(0, Number(row.bonus_exams_remaining) || 0),
    bonusExamsGranted: Math.max(0, Number(row.bonus_exams_granted) || def.bonusExams),
    maxFileSizeMb: Number(row.max_file_size_mb) || def.maxFileSizeMb,
    maxMaterials: Number(row.max_materials) || def.maxMaterials,
    maxOcrPages: Number(row.max_ocr_pages) || def.maxOcrPages,
    privateExamsEnabled: Boolean(row.private_exams_enabled ?? def.privateExamsEnabled),
    spacedDrillEnabled: def.spacedDrillEnabled,
    autoFlashcardsEnabled: def.autoFlashcardsEnabled,
    credibilityExportEnabled: def.credibilityExportEnabled,
  };
}

export class WalletService {
  private readonly providers: Record<PaymentProviderName, PaymentProviderAdapter>;
  private readonly useRemoteDb: boolean;
  private supabaseClient: SupabaseClient | null = null;

  // In-memory deterministic ledger used in Jest tests or offline dev
  private memBalances = new Map<string, number>();
  private memTxByRef = new Map<string, WalletTransactionRecord>();
  private memTxList = new Map<string, WalletTransactionRecord[]>();
  private memTiers = new Map<string, UserTierBatteryState>();

  constructor(options?: {
    providers?: Partial<Record<PaymentProviderName, PaymentProviderAdapter>>;
    useRemoteDb?: boolean;
  }) {
    this.providers = {
      paystack: options?.providers?.paystack ?? new PaystackPaymentAdapter(),
      stripe: options?.providers?.stripe ?? new StripePaymentAdapter(),
    };
    this.useRemoteDb = options?.useRemoteDb ?? process.env.NODE_ENV !== 'test';
  }

  private getSupabase(): SupabaseClient | null {
    if (!this.useRemoteDb) return null;
    if (this.supabaseClient) return this.supabaseClient;
    const key = config.supabaseServiceKey || config.supabaseAnonKey;
    if (!config.supabaseUrl || !key) return null;

    this.supabaseClient = createClient(config.supabaseUrl, key, {
      auth: { autoRefreshToken: false, persistSession: false },
      global: { headers: { 'X-Client-Info': 'soma-wallet-service' } },
    });
    return this.supabaseClient;
  }

  async getTierState(userId: string): Promise<UserTierBatteryState> {
    if (!userId) return makeFreeTierState();
    const supabase = this.getSupabase();
    if (!supabase) {
      return this.memTiers.get(userId) ?? makeFreeTierState();
    }

    try {
      const { data, error } = await supabase
        .from('user_tier_batteries')
        .select('*')
        .eq('user_id', userId)
        .single();
      if (!error && data) {
        return hydrateTierState(data);
      }
    } catch (err: any) {
      logger.debug('[WalletService] Tier lookup fell back to Free', { error: err?.message });
    }
    return makeFreeTierState();
  }

  async getWalletSummary(userId: string): Promise<WalletSummary> {
    let balanceKobo = this.memBalances.get(userId) ?? 0;
    let recentTransactions = [...(this.memTxList.get(userId) ?? [])].slice(0, 20);
    const tier = await this.getTierState(userId);

    const supabase = this.getSupabase();
    if (supabase) {
      try {
        const [walletRes, txRes] = await Promise.all([
          supabase.from('user_wallets').select('balance_kobo').eq('user_id', userId).single(),
          supabase
            .from('wallet_transactions')
            .select('*')
            .eq('user_id', userId)
            .order('created_at', { ascending: false })
            .limit(20),
        ]);
        if (!walletRes.error && walletRes.data) {
          balanceKobo = Number(walletRes.data.balance_kobo) || 0;
        }
        if (!txRes.error && Array.isArray(txRes.data)) {
          recentTransactions = txRes.data.map((row: any) => ({
            id: row.id,
            userId: row.user_id,
            txType: row.tx_type,
            amountKobo: Number(row.amount_kobo) || 0,
            balanceAfterKobo: Number(row.balance_after_kobo) || 0,
            provider: row.provider || 'wallet',
            providerReference: row.provider_reference || '',
            metadata: row.metadata || {},
            createdAt: row.created_at,
          }));
        }
      } catch (err: any) {
        logger.warn('[WalletService] Failed to query wallet summary from DB', { error: err?.message });
      }
    }

    return {
      currency: 'NGN',
      balanceKobo,
      balanceNgn: Math.floor(balanceKobo / 100),
      tier,
      availableTiers: [
        TIER_DEFINITIONS.free,
        TIER_DEFINITIONS.solla,
        TIER_DEFINITIONS.metro,
        TIER_DEFINITIONS.astro,
      ],
      providers: Object.values(this.providers).map((p) => ({
        name: p.name,
        currency: p.supportedCurrency,
        channelsLabel: p.channelsLabel,
        configured: p.isConfigured(),
      })),
      recentTransactions,
    };
  }

  async initializeDeposit(params: {
    userId: string;
    email: string;
    provider: PaymentProviderName;
    amountNgn?: number;
    amountUsdCents?: number;
    callbackUrl: string;
  }): Promise<DepositInitOutput> {
    const adapter = this.providers[params.provider];
    if (!adapter) {
      throw Object.assign(new Error('Unsupported payment provider.'), { status: 400 });
    }
    if (!adapter.isConfigured()) {
      throw Object.assign(
        new Error(`${params.provider === 'paystack' ? 'Paystack' : 'Stripe'} deposits are not enabled yet.`),
        { status: 503 }
      );
    }

    const reference = `soma_${params.provider}_${crypto.randomUUID().replace(/-/g, '').slice(0, 18)}`;

    if (params.provider === 'paystack') {
      const ngn = Math.round(Number(params.amountNgn) || 0);
      if (ngn < MIN_DEPOSIT_NGN || ngn > 500_000) {
        throw Object.assign(new Error(`Paystack deposits must be between NGN ${MIN_DEPOSIT_NGN} and NGN 500,000.`), {
          status: 400,
        });
      }
      return adapter.initializeDeposit({
        userId: params.userId,
        email: params.email,
        amountMinor: ngn * 100,
        currency: 'NGN',
        callbackUrl: params.callbackUrl,
        reference,
      });
    }

    const usdCents = Math.round(Number(params.amountUsdCents) || 0);
    if (usdCents < MIN_DEPOSIT_USD_CENTS || usdCents > 50_000) {
      throw Object.assign(new Error('Stripe top-ups must be between $5.00 and $500.00 USD.'), {
        status: 400,
      });
    }
    return adapter.initializeDeposit({
      userId: params.userId,
      email: params.email,
      amountMinor: usdCents,
      currency: 'USD',
      callbackUrl: params.callbackUrl,
      reference,
    });
  }

  async creditWalletDeposit(params: {
    userId: string;
    amountKobo: number;
    provider: PaymentProviderName;
    reference: string;
    metadata?: Record<string, unknown>;
  }): Promise<{ credited: boolean; balanceKobo: number }> {
    if (params.amountKobo <= 0) {
      throw Object.assign(new Error('Deposit amount must be positive.'), { status: 400 });
    }

    const supabase = this.getSupabase();
    if (supabase) {
      const { data, error } = await supabase.rpc('credit_wallet_deposit', {
        p_user_id: params.userId,
        p_amount_kobo: params.amountKobo,
        p_provider: params.provider,
        p_provider_reference: params.reference,
        p_metadata: params.metadata ?? {},
      });
      if (error) throw new Error(`Wallet credit failed: ${error.message}`);
      const row = Array.isArray(data) ? data[0] : data;
      return {
        credited: Boolean(row?.credited),
        balanceKobo: Number(row?.balance_kobo) || 0,
      };
    }

    // Atomic idempotent in-memory ledger
    if (this.memTxByRef.has(params.reference)) {
      return { credited: false, balanceKobo: this.memBalances.get(params.userId) ?? 0 };
    }
    const next = (this.memBalances.get(params.userId) ?? 0) + params.amountKobo;
    this.memBalances.set(params.userId, next);
    const tx: WalletTransactionRecord = {
      id: crypto.randomUUID(),
      userId: params.userId,
      txType: 'deposit',
      amountKobo: params.amountKobo,
      balanceAfterKobo: next,
      provider: params.provider,
      providerReference: params.reference,
      metadata: params.metadata,
      createdAt: new Date().toISOString(),
    };
    this.memTxByRef.set(params.reference, tx);
    this.memTxList.set(params.userId, [tx, ...(this.memTxList.get(params.userId) ?? [])]);
    return { credited: true, balanceKobo: next };
  }

  async handleWebhook(
    provider: PaymentProviderName,
    rawBody: Buffer,
    signatureHeader: string | undefined
  ): Promise<{ accepted: boolean; credited: boolean; balanceKobo?: number }> {
    const adapter = this.providers[provider];
    const verified = adapter.verifyWebhook(rawBody, signatureHeader);
    if (!verified) {
      return { accepted: false, credited: false };
    }

    const result = await this.creditWalletDeposit({
      userId: verified.userId,
      amountKobo: verified.amountKobo,
      provider: verified.provider,
      reference: verified.reference,
      metadata: verified.metadata,
    });

    return { accepted: true, credited: result.credited, balanceKobo: result.balanceKobo };
  }

  async purchaseTier(userId: string, tierId: PaidTierId): Promise<{
    success: boolean;
    balanceKobo: number;
    tier: UserTierBatteryState;
  }> {
    if (!isPaidTierId(tierId)) {
      throw Object.assign(new Error('Invalid tier selected. Choose Solla, Metro, or Astro.'), {
        status: 400,
      });
    }

    const def = TIER_DEFINITIONS[tierId];
    const supabase = this.getSupabase();

    if (supabase) {
      const { data, error } = await supabase.rpc('purchase_tier_pack', {
        p_user_id: userId,
        p_tier: def.id,
        p_price_kobo: def.priceKobo,
        p_bonus_exams: def.bonusExams,
        p_max_file_mb: def.maxFileSizeMb,
        p_max_materials: def.maxMaterials,
        p_max_ocr_pages: def.maxOcrPages,
        p_private_enabled: def.privateExamsEnabled,
      });
      if (error) throw new Error(`Tier purchase failed: ${error.message}`);
      const row = Array.isArray(data) ? data[0] : data;
      const tier = await this.getTierState(userId);
      return {
        success: Boolean(row?.success),
        balanceKobo: Number(row?.balance_kobo) || 0,
        tier,
      };
    }

    const curBalance = this.memBalances.get(userId) ?? 0;
    if (curBalance < def.priceKobo) {
      return {
        success: false,
        balanceKobo: curBalance,
        tier: this.memTiers.get(userId) ?? makeFreeTierState(),
      };
    }

    const nextBalance = curBalance - def.priceKobo;
    this.memBalances.set(userId, nextBalance);

    const prevTier = this.memTiers.get(userId) ?? makeFreeTierState();
    const nextRemaining = prevTier.bonusExamsRemaining + def.bonusExams;
    const nextTier: UserTierBatteryState = {
      activeTier: def.id,
      tierName: def.name,
      codename: def.codename,
      bonusExamsRemaining: nextRemaining,
      bonusExamsGranted: nextRemaining,
      maxFileSizeMb: Math.max(prevTier.maxFileSizeMb, def.maxFileSizeMb),
      maxMaterials: Math.max(prevTier.maxMaterials, def.maxMaterials),
      maxOcrPages: Math.max(prevTier.maxOcrPages, def.maxOcrPages),
      privateExamsEnabled: prevTier.privateExamsEnabled || def.privateExamsEnabled,
      spacedDrillEnabled: true,
      autoFlashcardsEnabled: true,
      credibilityExportEnabled: prevTier.credibilityExportEnabled || def.credibilityExportEnabled,
    };
    this.memTiers.set(userId, nextTier);

    const tx: WalletTransactionRecord = {
      id: crypto.randomUUID(),
      userId,
      txType: 'tier_purchase',
      amountKobo: -def.priceKobo,
      balanceAfterKobo: nextBalance,
      provider: 'wallet',
      providerReference: `tier_${def.id}_${crypto.randomUUID().slice(0, 12)}`,
      metadata: { tier: def.id, bonusExams: def.bonusExams },
      createdAt: new Date().toISOString(),
    };
    this.memTxList.set(userId, [tx, ...(this.memTxList.get(userId) ?? [])]);

    return { success: true, balanceKobo: nextBalance, tier: nextTier };
  }

  /**
   * Consume 1 paid battery exam from the user's active tier.
   * When the final bonus exam is consumed, automatically drops the user back to Free tier.
   */
  async reserveTierBatterySlot(userId: string): Promise<TierBatteryReservation> {
    const tierBefore = await this.getTierState(userId);
    if (tierBefore.bonusExamsRemaining <= 0) {
      return {
        consumed: false,
        droppedToFree: false,
        tierBefore,
        tierAfter: tierBefore,
        rollback: async () => {},
      };
    }

    const supabase = this.getSupabase();
    if (supabase) {
      const { data, error } = await supabase.rpc('consume_tier_battery_exam', {
        p_user_id: userId,
      });
      if (error) {
        logger.warn('[WalletService] consume_tier_battery_exam RPC failed', { error: error.message });
        return {
          consumed: false,
          droppedToFree: false,
          tierBefore,
          tierAfter: tierBefore,
          rollback: async () => {},
        };
      }
      const row = Array.isArray(data) ? data[0] : data;
      const consumed = Boolean(row?.consumed);
      const droppedToFree = Boolean(row?.dropped_to_free);
      const tierAfter = await this.getTierState(userId);
      let rolledBack = false;
      return {
        consumed,
        droppedToFree,
        tierBefore,
        tierAfter,
        rollback: async () => {
          if (rolledBack || !consumed) return;
          rolledBack = true;
          await supabase
            .from('user_tier_batteries')
            .upsert({
              user_id: userId,
              active_tier: tierBefore.activeTier,
              bonus_exams_remaining: tierBefore.bonusExamsRemaining,
              bonus_exams_granted: tierBefore.bonusExamsGranted,
              max_file_size_mb: tierBefore.maxFileSizeMb,
              max_materials: tierBefore.maxMaterials,
              max_ocr_pages: tierBefore.maxOcrPages,
              private_exams_enabled: tierBefore.privateExamsEnabled,
              updated_at: new Date().toISOString(),
            });
        },
      };
    }

    const nextRem = tierBefore.bonusExamsRemaining - 1;
    const droppedToFree = nextRem <= 0;
    const tierAfter: UserTierBatteryState = droppedToFree
      ? makeFreeTierState()
      : { ...tierBefore, bonusExamsRemaining: nextRem };

    this.memTiers.set(userId, tierAfter);
    let rolledBack = false;
    return {
      consumed: true,
      droppedToFree,
      tierBefore,
      tierAfter,
      rollback: async () => {
        if (rolledBack) return;
        rolledBack = true;
        this.memTiers.set(userId, tierBefore);
      },
    };
  }

  resetForTesting(): void {
    this.memBalances.clear();
    this.memTxByRef.clear();
    this.memTxList.clear();
    this.memTiers.clear();
  }
}

export const walletService = new WalletService();
export default walletService;
