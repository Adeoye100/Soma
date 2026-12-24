import { getAuthToken } from './authToken';
import { apiUrl } from '../utils/apiBase';

export type TierId = 'free' | 'solla' | 'metro' | 'astro';
export type PaidTierId = 'solla' | 'metro' | 'astro';
export type PaymentProviderName = 'paystack' | 'stripe';

export interface TierDefinition {
  id: TierId;
  rank: number;
  name: string;
  codename: string;
  tagline: string;
  bonusExams: number;
  priceNgn: number;
  priceKobo: number;
  priceUsdCents: number;
  maxFileSizeMb: number;
  maxMaterials: number;
  maxOcrPages: number;
  privateExamsEnabled: boolean;
  spacedDrillEnabled: boolean;
  autoFlashcardsEnabled: boolean;
  credibilityExportEnabled: boolean;
  priorityAiRouting: boolean;
  perks: string[];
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

export interface WalletTransactionItem {
  id: string;
  txType: 'deposit' | 'tier_purchase' | 'refund';
  amountKobo: number;
  balanceAfterKobo: number;
  provider: string;
  providerReference: string;
  createdAt: string;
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
  recentTransactions: WalletTransactionItem[];
}

export async function getWalletSummary(): Promise<WalletSummary> {
  const token = await getAuthToken();
  if (!token) throw new Error('Please sign in to view your Somma Wallet.');
  const res = await fetch(apiUrl('/api/wallet'), {
    method: 'GET',
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    throw new Error('Could not load wallet details right now.');
  }
  const data = await res.json();
  return data.wallet;
}

export async function initializeWalletDeposit(params: {
  provider: PaymentProviderName;
  amountNgn?: number;
  amountUsdCents?: number;
}): Promise<{ authorizationUrl: string; reference: string }> {
  const token = await getAuthToken();
  if (!token) throw new Error('Please sign in to deposit funds.');
  const res = await fetch(apiUrl('/api/wallet/deposit/init'), {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(params),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.message || data?.error || 'Could not start deposit.');
  }
  return data.deposit;
}

export async function purchaseTierPack(tier: PaidTierId): Promise<{
  balanceNgn: number;
  tier: UserTierBatteryState;
  message: string;
}> {
  const token = await getAuthToken();
  if (!token) throw new Error('Please sign in to activate a tier pack.');
  const res = await fetch(apiUrl('/api/wallet/upgrade'), {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ tier }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.message || data?.error || 'Could not activate tier pack.');
  }
  return {
    balanceNgn: data.balanceNgn,
    tier: data.tier,
    message: data.message || 'Tier pack activated.',
  };
}
