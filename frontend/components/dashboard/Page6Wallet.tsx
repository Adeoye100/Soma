import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Wallet,
  BatteryCharging,
  Lock,
  Check,
  ArrowUpRight,
  Layers,
  RotateCcw,
  Sparkles,
  AlertCircle,
  LoaderCircle,
} from 'lucide-react';
import { ExamResult } from '../../types';
import {
  getWalletSummary,
  initializeWalletDeposit,
  PaidTierId,
  PaymentProviderName,
  purchaseTierPack,
  WalletSummary,
} from '../../services/walletApi';

interface Page6WalletProps {
  history: ExamResult[];
}

const PAYSTACK_PRESETS_NGN = [500, 1000, 2000, 5000] as const;
const STRIPE_PRESETS_USD = [5, 10, 20] as const;

export const Page6Wallet: React.FC<Page6WalletProps> = ({ history }) => {
  const [wallet, setWallet] = useState<WalletSummary | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [provider, setProvider] = useState<PaymentProviderName>('paystack');
  const [depositNgn, setDepositNgn] = useState<number>(1000);
  const [depositUsd, setDepositUsd] = useState<number>(5);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [flashcardIndex, setFlashcardIndex] = useState(0);
  const [flashcardRevealed, setFlashcardRevealed] = useState(false);

  const loadWallet = useCallback(async () => {
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const summary = await getWalletSummary();
      setWallet(summary);
    } catch (err: any) {
      setErrorMessage(err?.message || 'Could not load wallet details.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadWallet();
  }, [loadWallet]);

  // Zero-AI-cost client-side perks derived directly from the student's existing exam history
  const missedDrillCards = useMemo(() => {
    const cards: Array<{ id: string; question: string; answer: string; topic: string }> = [];
    for (const exam of history) {
      exam.questions.forEach((q, idx) => {
        const ev = exam.evaluations[idx];
        if (ev && !ev.isCorrect && (ev.correctAnswer || q.correctAnswer)) {
          cards.push({
            id: `${exam.examId || exam.date || 'h'}-${q.id || idx}`,
            question: q.question,
            answer: ev.correctAnswer || q.correctAnswer,
            topic: ev.topic || q.topic || 'General',
          });
        }
      });
    }
    return cards.slice(0, 30);
  }, [history]);

  const handleDeposit = async () => {
    setBusyAction('deposit');
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const init = await initializeWalletDeposit(
        provider === 'paystack'
          ? { provider: 'paystack', amountNgn: depositNgn }
          : { provider: 'stripe', amountUsdCents: depositUsd * 100 }
      );
      if (init.authorizationUrl) {
        window.location.assign(init.authorizationUrl);
      }
    } catch (err: any) {
      setErrorMessage(err?.message || 'Could not initialize wallet deposit.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleActivateTier = async (tierId: PaidTierId) => {
    setBusyAction(`tier:${tierId}`);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const res = await purchaseTierPack(tierId);
      setStatusMessage(res.message);
      await loadWallet();
    } catch (err: any) {
      setErrorMessage(err?.message || 'Could not activate tier pack.');
    } finally {
      setBusyAction(null);
    }
  };

  if (isLoading && !wallet) {
    return (
      <div className="w-full max-w-6xl mx-auto py-16 flex items-center justify-center gap-2 text-xs font-mono text-text-2">
        <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
        <span>Loading Somma Wallet…</span>
      </div>
    );
  }

  const tier = wallet?.tier;
  const batteryTotal = Math.max(tier?.bonusExamsGranted || 0, tier?.bonusExamsRemaining || 0, 1);
  const batteryPct = tier && tier.bonusExamsRemaining > 0
    ? Math.min(100, Math.round((tier.bonusExamsRemaining / batteryTotal) * 100))
    : 0;

  return (
    <div className="w-full max-w-6xl mx-auto flex flex-col gap-6 pb-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-border pb-5">
        <div className="flex flex-col gap-1.5">
          <div className="inline-flex items-center gap-2 text-[11px] font-mono uppercase tracking-widest text-text-3">
            <Wallet className="size-3.5" aria-hidden="true" />
            <span>Somma Wallet · Prepaid Battery-Life Tiers</span>
          </div>
          <h1
            className="font-serif text-2xl sm:text-3xl font-medium tracking-tight text-text-1"
            style={{ fontFamily: "'ITC Garamond Std', Georgia, serif" }}
          >
            Pay only for the exams you need. No subscriptions.
          </h1>
          <p className="text-xs sm:text-sm text-text-2 max-w-2xl">
            Fund your wallet via card-free Bank Transfer, OPay, USSD (Paystack) or international USD (Stripe). Activate a battery pack anytime; when your battery runs out, your account returns cleanly to Free with unlimited Community Marketplace access.
          </p>
        </div>
      </div>

      {statusMessage && (
        <div role="status" className="border border-primary bg-surface-2 px-4 py-3 text-xs text-text-1">
          [OK] {statusMessage}
        </div>
      )}
      {errorMessage && (
        <div role="alert" className="flex items-center gap-2 border border-border bg-surface-2 px-4 py-3 text-xs text-text-1">
          <AlertCircle className="size-4 shrink-0" aria-hidden="true" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Wallet Balance + Battery Meter + Deposit Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Balance & Battery */}
        <div className="lg:col-span-5 border border-border bg-surface-1 p-5 flex flex-col justify-between gap-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <span className="text-[10px] font-mono uppercase tracking-widest text-text-3">
                Wallet Balance
              </span>
              <p className="mt-1 text-3xl font-mono font-bold tabular-nums text-text-1" data-testid="wallet-balance">
                NGN {(wallet?.balanceNgn ?? 0).toLocaleString()}
              </p>
            </div>
            <span className="inline-flex items-center px-2.5 py-1 border border-primary bg-primary text-primary-foreground text-[10px] font-mono font-semibold uppercase tracking-wider">
              {tier ? `${tier.tierName} · ${tier.codename}` : 'Free · Starter'}
            </span>
          </div>

          <div className="space-y-2 border-t border-border pt-4">
            <div className="flex items-center justify-between text-xs font-mono">
              <span className="inline-flex items-center gap-1.5 text-text-2">
                <BatteryCharging className="size-4 text-text-1" aria-hidden="true" />
                <span>Tier Exam Battery</span>
              </span>
              <span className="text-text-1 font-semibold tabular-nums" data-testid="wallet-battery-count">
                {tier?.bonusExamsRemaining ?? 0} exams left
              </span>
            </div>
            <div className="h-2.5 w-full border border-border bg-base overflow-hidden">
              <div
                className="h-full bg-primary transition-[width] duration-300"
                style={{ width: `${batteryPct}%` }}
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono text-text-3 pt-1">
              <span>Max file: {tier?.maxFileSizeMb ?? 50} MB</span>
              <span>Max docs: {tier?.maxMaterials ?? 3}</span>
              <span>Private exams: {tier?.privateExamsEnabled ? 'Unlocked' : 'Pro (Metro)+'}</span>
            </div>
          </div>
        </div>

        {/* Deposit Panel */}
        <div className="lg:col-span-7 border border-border bg-surface-1 p-5 flex flex-col justify-between gap-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-text-1">Deposit to Wallet</h2>
              <p className="text-xs text-text-3">
                Zero recurring charges. Funds stay in your wallet until you activate a pack.
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setProvider('paystack')}
                className={`h-8 px-3 border text-xs font-mono transition-colors ${
                  provider === 'paystack'
                    ? 'border-primary bg-primary text-primary-foreground font-semibold'
                    : 'border-border bg-base text-text-2 hover:text-text-1'
                }`}
              >
                Paystack (NGN)
              </button>
              <button
                type="button"
                onClick={() => setProvider('stripe')}
                className={`h-8 px-3 border text-xs font-mono transition-colors ${
                  provider === 'stripe'
                    ? 'border-primary bg-primary text-primary-foreground font-semibold'
                    : 'border-border bg-base text-text-2 hover:text-text-1'
                }`}
              >
                Stripe (USD)
              </button>
            </div>
          </div>

          {provider === 'paystack' ? (
            <div className="space-y-3">
              <p className="text-[11px] font-mono text-text-2">
                Card-free Bank Transfer, OPay, PalmPay, USSD, or Naira Card · 1.5% fee (flat fee waived below NGN 2,500)
              </p>
              <div className="flex flex-wrap gap-2">
                {PAYSTACK_PRESETS_NGN.map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => setDepositNgn(amt)}
                    className={`h-9 px-3 border text-xs font-mono tabular-nums transition-colors ${
                      depositNgn === amt
                        ? 'border-primary bg-primary text-primary-foreground font-semibold'
                        : 'border-border bg-base text-text-2 hover:text-text-1'
                    }`}
                  >
                    NGN {amt.toLocaleString()}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-[11px] font-mono text-text-2">
                International Card, Apple Pay, or Google Pay · Minimum $5 USD top-up
              </p>
              <div className="flex flex-wrap gap-2">
                {STRIPE_PRESETS_USD.map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => setDepositUsd(amt)}
                    className={`h-9 px-3 border text-xs font-mono tabular-nums transition-colors ${
                      depositUsd === amt
                        ? 'border-primary bg-primary text-primary-foreground font-semibold'
                        : 'border-border bg-base text-text-2 hover:text-text-1'
                    }`}
                  >
                    ${amt} USD
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="flex items-center justify-end pt-2 border-t border-border">
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleDeposit()}
              className="inline-flex h-9 items-center gap-2 rounded-none border border-primary bg-primary px-4 text-xs font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
            >
              <span>
                {busyAction === 'deposit'
                  ? 'Redirecting…'
                  : provider === 'paystack'
                    ? `Deposit NGN ${depositNgn.toLocaleString()} via Paystack`
                    : `Deposit $${depositUsd} via Stripe`}
              </span>
              <ArrowUpRight className="size-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      {/* Tier Pack Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4" data-testid="tier-cards-grid">
        {(wallet?.availableTiers ?? []).map((t) => {
          const isCurrent = tier?.activeTier === t.id;
          const isPaid = t.id !== 'free';
          const canAfford = (wallet?.balanceKobo ?? 0) >= t.priceKobo;

          return (
            <article
              key={t.id}
              data-testid={`tier-card-${t.id}`}
              className={`flex flex-col justify-between gap-4 border p-4 bg-surface-1 ${
                isCurrent ? 'border-primary' : 'border-border'
              }`}
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-mono uppercase tracking-widest text-text-3">
                    Tier {t.rank} · {t.name}
                  </span>
                  {isCurrent && (
                    <span className="px-1.5 py-0.5 border border-primary bg-primary text-primary-foreground text-[9px] font-mono uppercase font-semibold">
                      Active
                    </span>
                  )}
                </div>

                <div>
                  <h3 className="text-lg font-bold text-text-1">{t.codename}</h3>
                  <p className="mt-0.5 text-2xl font-mono font-bold text-text-1 tabular-nums">
                    {t.priceNgn === 0 ? 'Free' : `NGN ${t.priceNgn.toLocaleString()}`}
                  </p>
                  <p className="mt-1 text-xs text-text-2">{t.tagline}</p>
                </div>

                <div className="grid grid-cols-2 gap-1.5 pt-2 border-t border-border text-[10px] font-mono text-text-2">
                  <span>Battery: {t.bonusExams > 0 ? `+${t.bonusExams}` : '3 starter'}</span>
                  <span>Upload: {t.maxFileSizeMb} MB</span>
                  <span>Docs: {t.maxMaterials} max</span>
                  <span>Private: {t.privateExamsEnabled ? 'Yes' : 'No'}</span>
                </div>

                <ul className="space-y-1.5 pt-2 border-t border-border text-xs text-text-2">
                  {t.perks.map((perk, idx) => (
                    <li key={idx} className="flex items-start gap-2">
                      <Check className="size-3.5 shrink-0 mt-0.5 text-text-1" aria-hidden="true" />
                      <span>{perk}</span>
                    </li>
                  ))}
                </ul>
              </div>

              {isPaid ? (
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => void handleActivateTier(t.id as PaidTierId)}
                  className="w-full h-9 inline-flex items-center justify-center gap-2 border border-primary bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 disabled:opacity-50"
                >
                  {busyAction === `tier:${t.id}`
                    ? 'Activating…'
                    : canAfford
                      ? `Activate ${t.codename} (+${t.bonusExams})`
                      : `Top up NGN ${t.priceNgn.toLocaleString()} for ${t.codename}`}
                </button>
              ) : (
                <div className="h-9 flex items-center justify-center border border-border bg-base text-[11px] font-mono text-text-3">
                  Default Tier + Free Marketplace
                </div>
              )}
            </article>
          );
        })}
      </div>

      {/* Zero-Cost Client-Side Tier Perks (Spaced Missed-Question Flashcards — 0 AI Tokens) */}
      <div className="border border-border bg-surface-1 p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="size-4 text-text-1" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-text-1">
              Zero-AI Missed-Question Flashcard Drill (Solla+)
            </h2>
          </div>
          <span className="text-[10px] font-mono uppercase text-text-3">
            {tier?.autoFlashcardsEnabled ? `${missedDrillCards.length} cards ready` : 'Unlocks on Solla+'}
          </span>
        </div>

        {!tier?.autoFlashcardsEnabled ? (
          <div className="flex items-center gap-2 text-xs text-text-2">
            <Lock className="size-3.5 shrink-0" aria-hidden="true" />
            <span>
              Activate Solla, Metro, or Astro to auto-build instant client-side flashcards from every question you missed across past exams (0 extra AI tokens).
            </span>
          </div>
        ) : missedDrillCards.length === 0 ? (
          <p className="text-xs text-text-2">
            No missed questions in your recent history yet. Take an exam and any missed items will automatically appear here for spaced review.
          </p>
        ) : (
          <div className="border border-border bg-base p-4 space-y-3">
            <div className="flex items-center justify-between text-[10px] font-mono text-text-3">
              <span>{missedDrillCards[flashcardIndex % missedDrillCards.length].topic}</span>
              <span>
                Card {(flashcardIndex % missedDrillCards.length) + 1} / {missedDrillCards.length}
              </span>
            </div>
            <p className="text-sm font-medium text-text-1">
              {missedDrillCards[flashcardIndex % missedDrillCards.length].question}
            </p>
            {flashcardRevealed && (
              <div className="border-t border-border pt-2.5 text-xs text-text-2">
                <strong className="text-text-1">Correct Answer:</strong>{' '}
                {missedDrillCards[flashcardIndex % missedDrillCards.length].answer}
              </div>
            )}
            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => setFlashcardRevealed((v) => !v)}
                className="h-8 px-3 border border-border bg-surface-2 text-xs font-mono text-text-1 hover:border-primary"
              >
                {flashcardRevealed ? 'Hide Answer' : 'Reveal Answer'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setFlashcardRevealed(false);
                  setFlashcardIndex((i) => i + 1);
                }}
                className="inline-flex h-8 items-center gap-1.5 px-3 border border-primary bg-primary text-primary-foreground text-xs font-mono font-semibold"
              >
                <RotateCcw className="size-3" aria-hidden="true" />
                <span>Next Card</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Wallet Ledger */}
      <div className="border border-border bg-surface-1 p-5 space-y-3">
        <div className="flex items-center gap-2">
          <Layers className="size-4 text-text-1" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-text-1">Recent Wallet Activity</h2>
        </div>
        {!wallet?.recentTransactions.length ? (
          <p className="text-xs text-text-3 font-mono">No wallet transactions yet.</p>
        ) : (
          <div className="divide-y divide-border text-xs font-mono">
            {wallet.recentTransactions.map((tx) => (
              <div key={tx.id} className="py-2 flex items-center justify-between gap-2">
                <span className="text-text-2 uppercase">{tx.txType.replace('_', ' ')} ({tx.provider})</span>
                <span className="text-text-1 font-semibold tabular-nums">
                  {tx.amountKobo >= 0 ? '+' : '-'}NGN {Math.abs(Math.round(tx.amountKobo / 100)).toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default Page6Wallet;
