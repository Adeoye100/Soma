import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import Page6Wallet from './Page6Wallet';
import * as walletApi from '../../services/walletApi';

describe('Page6Wallet (Somma Wallet, Paystack + Stripe & Solla/Metro/Astro Tiers)', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('displays wallet balance, all 4 battery tiers with realistic caps, and activates a pack from wallet', async () => {
    const mockSummary: walletApi.WalletSummary = {
      currency: 'NGN',
      balanceKobo: 150_000,
      balanceNgn: 1500,
      tier: {
        activeTier: 'free',
        tierName: 'Free',
        codename: 'Starter',
        bonusExamsRemaining: 0,
        bonusExamsGranted: 0,
        maxFileSizeMb: 50,
        maxMaterials: 3,
        maxOcrPages: 10,
        privateExamsEnabled: false,
        spacedDrillEnabled: false,
        autoFlashcardsEnabled: false,
        credibilityExportEnabled: false,
      },
      availableTiers: [
        {
          id: 'free', rank: 1, name: 'Free', codename: 'Starter', tagline: '3 starter exams',
          bonusExams: 0, priceNgn: 0, priceKobo: 0, priceUsdCents: 0,
          maxFileSizeMb: 50, maxMaterials: 3, maxOcrPages: 10,
          privateExamsEnabled: false, spacedDrillEnabled: false, autoFlashcardsEnabled: false,
          credibilityExportEnabled: false, priorityAiRouting: false, perks: ['3 starter exams'],
        },
        {
          id: 'solla', rank: 2, name: 'Plus', codename: 'Solla', tagline: '+3 battery',
          bonusExams: 3, priceNgn: 500, priceKobo: 50_000, priceUsdCents: 100,
          maxFileSizeMb: 150, maxMaterials: 6, maxOcrPages: 20,
          privateExamsEnabled: false, spacedDrillEnabled: true, autoFlashcardsEnabled: true,
          credibilityExportEnabled: false, priorityAiRouting: true, perks: ['150 MB upload'],
        },
        {
          id: 'metro', rank: 3, name: 'Pro', codename: 'Metro', tagline: '+6 battery + Private',
          bonusExams: 6, priceNgn: 1000, priceKobo: 100_000, priceUsdCents: 200,
          maxFileSizeMb: 250, maxMaterials: 10, maxOcrPages: 35,
          privateExamsEnabled: true, spacedDrillEnabled: true, autoFlashcardsEnabled: true,
          credibilityExportEnabled: true, priorityAiRouting: true, perks: ['Private exams'],
        },
        {
          id: 'astro', rank: 4, name: 'Max', codename: 'Astro', tagline: '+9 battery + 300 MB',
          bonusExams: 9, priceNgn: 1500, priceKobo: 150_000, priceUsdCents: 300,
          maxFileSizeMb: 300, maxMaterials: 15, maxOcrPages: 50,
          privateExamsEnabled: true, spacedDrillEnabled: true, autoFlashcardsEnabled: true,
          credibilityExportEnabled: true, priorityAiRouting: true, perks: ['300 MB & 15 docs'],
        },
      ],
      providers: [
        { name: 'paystack', currency: 'NGN', channelsLabel: 'Bank Transfer / OPay / USSD', configured: true },
        { name: 'stripe', currency: 'USD', channelsLabel: 'International Card ($5+)', configured: true },
      ],
      recentTransactions: [],
    };

    vi.spyOn(walletApi, 'getWalletSummary').mockResolvedValue(mockSummary);
    const upgradeSpy = vi.spyOn(walletApi, 'purchaseTierPack').mockResolvedValue({
      balanceNgn: 500,
      message: 'Metro battery pack activated.',
      tier: {
        ...mockSummary.tier,
        activeTier: 'metro',
        tierName: 'Pro',
        codename: 'Metro',
        bonusExamsRemaining: 6,
        bonusExamsGranted: 6,
        maxFileSizeMb: 250,
        maxMaterials: 10,
        privateExamsEnabled: true,
      },
    });

    render(<Page6Wallet history={[]} />);

    await waitFor(() => {
      expect(screen.getByTestId('wallet-balance')).toHaveTextContent('NGN 1,500');
    });

    expect(screen.getByTestId('tier-card-solla')).toHaveTextContent('150 MB');
    expect(screen.getByTestId('tier-card-metro')).toHaveTextContent('250 MB');
    expect(screen.getByTestId('tier-card-astro')).toHaveTextContent('300 MB');
    expect(screen.getByTestId('tier-card-astro')).toHaveTextContent('15 max');

    fireEvent.click(screen.getByRole('button', { name: /Activate Metro \(\+6\)/i }));

    await waitFor(() => {
      expect(upgradeSpy).toHaveBeenCalledWith('metro');
    });
  });
});
