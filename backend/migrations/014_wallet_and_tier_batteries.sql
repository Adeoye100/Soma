-- Migration 014: Somma Wallet (Immutable Ledger) & Prepaid Battery-Life Tiers
-- Branch: feature/payments-tiers (run in Supabase SQL Editor when merging next year)
-- Supports Paystack (primary NGN card-free) + Stripe (secondary USD) deposits,
-- Solla (+3 / 150 MB / 6 docs), Metro (+6 / 250 MB / 10 docs / Private),
-- Astro (+9 / 300 MB / 15 docs / Private), and automatic drop back to Free when exhausted.

BEGIN;

-- 1. User wallets (amounts stored in minor units: kobo for NGN)
CREATE TABLE IF NOT EXISTS public.user_wallets (
  user_id      TEXT PRIMARY KEY,
  currency     TEXT NOT NULL DEFAULT 'NGN',
  balance_kobo BIGINT NOT NULL DEFAULT 0 CHECK (balance_kobo >= 0),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.user_wallets ENABLE ROW LEVEL SECURITY;

-- 2. Immutable double-entry wallet ledger
CREATE TABLE IF NOT EXISTS public.wallet_transactions (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id            TEXT NOT NULL,
  tx_type            TEXT NOT NULL CHECK (tx_type IN ('deposit', 'tier_purchase', 'refund')),
  amount_kobo        BIGINT NOT NULL,
  balance_after_kobo BIGINT NOT NULL CHECK (balance_after_kobo >= 0),
  provider           TEXT NOT NULL DEFAULT 'wallet',
  provider_reference TEXT UNIQUE,
  metadata           JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_wallet_transactions_user_created
  ON public.wallet_transactions (user_id, created_at DESC);

ALTER TABLE public.wallet_transactions ENABLE ROW LEVEL SECURITY;

-- 3. Active tier battery state (drops back to 'free' automatically when bonus_exams_remaining = 0)
CREATE TABLE IF NOT EXISTS public.user_tier_batteries (
  user_id               TEXT PRIMARY KEY,
  active_tier           TEXT NOT NULL DEFAULT 'free' CHECK (active_tier IN ('free', 'solla', 'metro', 'astro')),
  bonus_exams_remaining INTEGER NOT NULL DEFAULT 0 CHECK (bonus_exams_remaining >= 0),
  bonus_exams_granted   INTEGER NOT NULL DEFAULT 0 CHECK (bonus_exams_granted >= 0),
  max_file_size_mb      INTEGER NOT NULL DEFAULT 50,
  max_materials         INTEGER NOT NULL DEFAULT 3,
  max_ocr_pages         INTEGER NOT NULL DEFAULT 10,
  private_exams_enabled BOOLEAN NOT NULL DEFAULT false,
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.user_tier_batteries ENABLE ROW LEVEL SECURITY;

-- 4. Atomic idempotent wallet deposit credit RPC
CREATE OR REPLACE FUNCTION public.credit_wallet_deposit(
  p_user_id            TEXT,
  p_amount_kobo        BIGINT,
  p_provider           TEXT,
  p_provider_reference TEXT,
  p_metadata           JSONB DEFAULT '{}'::jsonb
)
RETURNS TABLE(credited BOOLEAN, balance_kobo BIGINT)
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_existing BIGINT;
  v_next     BIGINT;
BEGIN
  IF p_amount_kobo <= 0 THEN
    RAISE EXCEPTION 'Deposit amount must be positive';
  END IF;

  IF EXISTS (SELECT 1 FROM public.wallet_transactions WHERE provider_reference = p_provider_reference) THEN
    SELECT COALESCE(w.balance_kobo, 0) INTO v_existing
    FROM public.user_wallets w WHERE w.user_id = p_user_id;
    RETURN QUERY SELECT false, COALESCE(v_existing, 0);
    RETURN;
  END IF;

  INSERT INTO public.user_wallets (user_id, currency, balance_kobo, created_at, updated_at)
  VALUES (p_user_id, 'NGN', 0, NOW(), NOW())
  ON CONFLICT (user_id) DO NOTHING;

  SELECT w.balance_kobo INTO v_existing
  FROM public.user_wallets w
  WHERE w.user_id = p_user_id
  FOR UPDATE;

  v_next := v_existing + p_amount_kobo;

  UPDATE public.user_wallets
  SET balance_kobo = v_next,
      updated_at = NOW()
  WHERE user_id = p_user_id;

  INSERT INTO public.wallet_transactions (
    user_id, tx_type, amount_kobo, balance_after_kobo, provider, provider_reference, metadata
  ) VALUES (
    p_user_id, 'deposit', p_amount_kobo, v_next, p_provider, p_provider_reference, COALESCE(p_metadata, '{}'::jsonb)
  );

  RETURN QUERY SELECT true, v_next;
END;
$$;

-- 5. Atomic tier battery pack purchase RPC
CREATE OR REPLACE FUNCTION public.purchase_tier_pack(
  p_user_id         TEXT,
  p_tier            TEXT,
  p_price_kobo      BIGINT,
  p_bonus_exams     INTEGER,
  p_max_file_mb     INTEGER,
  p_max_materials   INTEGER,
  p_max_ocr_pages   INTEGER,
  p_private_enabled BOOLEAN
)
RETURNS TABLE(success BOOLEAN, balance_kobo BIGINT, active_tier TEXT, bonus_exams_remaining INTEGER)
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_balance BIGINT;
  v_next    BIGINT;
  v_cur_rem INTEGER := 0;
  v_new_rem INTEGER;
BEGIN
  INSERT INTO public.user_wallets (user_id, currency, balance_kobo, created_at, updated_at)
  VALUES (p_user_id, 'NGN', 0, NOW(), NOW())
  ON CONFLICT (user_id) DO NOTHING;

  SELECT w.balance_kobo INTO v_balance
  FROM public.user_wallets w
  WHERE w.user_id = p_user_id
  FOR UPDATE;

  IF v_balance < p_price_kobo THEN
    RETURN QUERY SELECT false, v_balance, 'free'::TEXT, 0;
    RETURN;
  END IF;

  v_next := v_balance - p_price_kobo;

  UPDATE public.user_wallets
  SET balance_kobo = v_next,
      updated_at = NOW()
  WHERE user_id = p_user_id;

  INSERT INTO public.wallet_transactions (
    user_id, tx_type, amount_kobo, balance_after_kobo, provider, provider_reference, metadata
  ) VALUES (
    p_user_id,
    'tier_purchase',
    -p_price_kobo,
    v_next,
    'wallet',
    'tier_' || p_tier || '_' || gen_random_uuid()::TEXT,
    jsonb_build_object('tier', p_tier, 'bonus_exams', p_bonus_exams)
  );

  INSERT INTO public.user_tier_batteries (
    user_id, active_tier, bonus_exams_remaining, bonus_exams_granted,
    max_file_size_mb, max_materials, max_ocr_pages, private_exams_enabled, updated_at
  ) VALUES (
    p_user_id, p_tier, p_bonus_exams, p_bonus_exams,
    p_max_file_mb, p_max_materials, p_max_ocr_pages, p_private_enabled, NOW()
  )
  ON CONFLICT (user_id) DO UPDATE SET
    active_tier = EXCLUDED.active_tier,
    bonus_exams_remaining = public.user_tier_batteries.bonus_exams_remaining + EXCLUDED.bonus_exams_remaining,
    bonus_exams_granted = public.user_tier_batteries.bonus_exams_remaining + EXCLUDED.bonus_exams_remaining,
    max_file_size_mb = GREATEST(public.user_tier_batteries.max_file_size_mb, EXCLUDED.max_file_size_mb),
    max_materials = GREATEST(public.user_tier_batteries.max_materials, EXCLUDED.max_materials),
    max_ocr_pages = GREATEST(public.user_tier_batteries.max_ocr_pages, EXCLUDED.max_ocr_pages),
    private_exams_enabled = public.user_tier_batteries.private_exams_enabled OR EXCLUDED.private_exams_enabled,
    updated_at = NOW()
  RETURNING public.user_tier_batteries.bonus_exams_remaining INTO v_new_rem;

  RETURN QUERY SELECT true, v_next, p_tier, v_new_rem;
END;
$$;

-- 6. Atomic battery consumption RPC: automatically drops user back to 'free' when bonus_exams_remaining hits 0
CREATE OR REPLACE FUNCTION public.consume_tier_battery_exam(p_user_id TEXT)
RETURNS TABLE(consumed BOOLEAN, active_tier TEXT, bonus_exams_remaining INTEGER, dropped_to_free BOOLEAN)
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_tier TEXT;
  v_rem  INTEGER;
  v_next INTEGER;
BEGIN
  SELECT b.active_tier, b.bonus_exams_remaining
  INTO v_tier, v_rem
  FROM public.user_tier_batteries b
  WHERE b.user_id = p_user_id
  FOR UPDATE;

  IF NOT FOUND OR v_rem <= 0 THEN
    RETURN QUERY SELECT false, 'free'::TEXT, 0, false;
    RETURN;
  END IF;

  v_next := v_rem - 1;

  IF v_next <= 0 THEN
    UPDATE public.user_tier_batteries
    SET active_tier = 'free',
        bonus_exams_remaining = 0,
        bonus_exams_granted = 0,
        max_file_size_mb = 50,
        max_materials = 3,
        max_ocr_pages = 10,
        private_exams_enabled = false,
        updated_at = NOW()
    WHERE user_id = p_user_id;

    RETURN QUERY SELECT true, 'free'::TEXT, 0, true;
    RETURN;
  END IF;

  UPDATE public.user_tier_batteries
  SET bonus_exams_remaining = v_next,
      updated_at = NOW()
  WHERE user_id = p_user_id;

  RETURN QUERY SELECT true, v_tier, v_next, false;
END;
$$;

COMMIT;

NOTIFY pgrst, 'reload schema';
