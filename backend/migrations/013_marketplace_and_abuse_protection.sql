-- Migration 013: Community Exam Marketplace metadata, 3-Exam Lifetime Free Starter Quotas,
-- and 3-Layer Zero-SMS Account Abuse Protection (Device Starter Pool + Trust Profiles).
-- Safe to run idempotently on existing production Supabase databases.

BEGIN;

-- 1. Extend clerk_exams with public Marketplace discovery columns (zero scores or raw notes stored)
ALTER TABLE public.clerk_exams
  ADD COLUMN IF NOT EXISTS is_public BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS course_code TEXT,
  ADD COLUMN IF NOT EXISTS course_title TEXT,
  ADD COLUMN IF NOT EXISTS creator_display_name TEXT,
  ADD COLUMN IF NOT EXISTS creator_avatar_seed TEXT,
  ADD COLUMN IF NOT EXISTS topics JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS attempt_count INTEGER NOT NULL DEFAULT 1;

-- Backfill course_title for existing exams cleanly
UPDATE public.clerk_exams
SET course_title = COALESCE(NULLIF(TRIM(course_title), ''), title)
WHERE course_title IS NULL OR TRIM(course_title) = '';

CREATE INDEX IF NOT EXISTS idx_clerk_exams_public_recent
  ON public.clerk_exams (is_public, created_at DESC)
  WHERE is_public = true;

CREATE INDEX IF NOT EXISTS idx_clerk_exams_public_popular
  ON public.clerk_exams (is_public, attempt_count DESC, created_at DESC)
  WHERE is_public = true;

CREATE INDEX IF NOT EXISTS idx_clerk_exams_public_course_code
  ON public.clerk_exams (course_code)
  WHERE is_public = true AND course_code IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_clerk_exams_public_fts
  ON public.clerk_exams
  USING GIN (
    to_tsvector(
      'english',
      COALESCE(course_code, '') || ' ' ||
      COALESCE(course_title, title, '') || ' ' ||
      COALESCE(description, '')
    )
  )
  WHERE is_public = true;

CREATE OR REPLACE FUNCTION public.increment_marketplace_exam_attempts(p_exam_id UUID)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_count INTEGER := 0;
BEGIN
  UPDATE public.clerk_exams
  SET attempt_count = COALESCE(attempt_count, 0) + 1,
      updated_at = NOW()
  WHERE id = p_exam_id AND is_public = true
  RETURNING attempt_count INTO v_count;

  RETURN COALESCE(v_count, 0);
END;
$$;

-- 2. Lifetime free starter AI exam quotas (3 total free AI exams per canonical identity, no daily reset)
CREATE TABLE IF NOT EXISTS public.lifetime_free_exam_quotas (
  identity_key TEXT PRIMARY KEY,
  used_count   INTEGER NOT NULL DEFAULT 0 CHECK (used_count >= 0),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.lifetime_free_exam_quotas ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.reserve_lifetime_free_exam_quota(
  p_identity_key TEXT,
  p_limit        INTEGER
)
RETURNS TABLE(allowed BOOLEAN, used_count INTEGER)
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_used INTEGER;
BEGIN
  INSERT INTO public.lifetime_free_exam_quotas (identity_key, used_count, created_at, updated_at)
  VALUES (p_identity_key, 0, NOW(), NOW())
  ON CONFLICT (identity_key) DO NOTHING;

  SELECT q.used_count INTO v_used
  FROM public.lifetime_free_exam_quotas q
  WHERE q.identity_key = p_identity_key
  FOR UPDATE;

  IF p_limit IS NOT NULL AND v_used >= p_limit THEN
    RETURN QUERY SELECT false, v_used;
    RETURN;
  END IF;

  UPDATE public.lifetime_free_exam_quotas
  SET used_count = v_used + 1,
      updated_at = NOW()
  WHERE identity_key = p_identity_key;

  RETURN QUERY SELECT true, v_used + 1;
END;
$$;

CREATE OR REPLACE FUNCTION public.release_lifetime_free_exam_quota(
  p_identity_key TEXT
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_used INTEGER := 0;
BEGIN
  UPDATE public.lifetime_free_exam_quotas
  SET used_count = GREATEST(0, used_count - 1),
      updated_at = NOW()
  WHERE identity_key = p_identity_key
  RETURNING used_count INTO v_used;

  RETURN COALESCE(v_used, 0);
END;
$$;

-- 3. Per-device starter AI exam pool (prevents creating multiple free accounts on one device)
CREATE TABLE IF NOT EXISTS public.device_exam_quotas (
  device_hash TEXT PRIMARY KEY,
  used_count  INTEGER NOT NULL DEFAULT 0 CHECK (used_count >= 0),
  user_ids    JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.device_exam_quotas ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.reserve_device_exam_quota(
  p_device_hash TEXT,
  p_limit       INTEGER,
  p_user_id     TEXT DEFAULT NULL
)
RETURNS TABLE(allowed BOOLEAN, used_count INTEGER)
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_used     INTEGER;
  v_user_ids JSONB;
BEGIN
  INSERT INTO public.device_exam_quotas (device_hash, used_count, user_ids, created_at, updated_at)
  VALUES (p_device_hash, 0, '[]'::jsonb, NOW(), NOW())
  ON CONFLICT (device_hash) DO NOTHING;

  SELECT d.used_count, d.user_ids INTO v_used, v_user_ids
  FROM public.device_exam_quotas d
  WHERE d.device_hash = p_device_hash
  FOR UPDATE;

  IF p_limit IS NOT NULL AND v_used >= p_limit THEN
    RETURN QUERY SELECT false, v_used;
    RETURN;
  END IF;

  IF p_user_id IS NOT NULL AND NOT (v_user_ids @> to_jsonb(ARRAY[p_user_id])) THEN
    v_user_ids := v_user_ids || to_jsonb(ARRAY[p_user_id]);
  END IF;

  UPDATE public.device_exam_quotas
  SET used_count = v_used + 1,
      user_ids = v_user_ids,
      updated_at = NOW()
  WHERE device_hash = p_device_hash;

  RETURN QUERY SELECT true, v_used + 1;
END;
$$;

CREATE OR REPLACE FUNCTION public.release_device_exam_quota(
  p_device_hash TEXT
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_used INTEGER := 0;
BEGIN
  UPDATE public.device_exam_quotas
  SET used_count = GREATEST(0, used_count - 1),
      updated_at = NOW()
  WHERE device_hash = p_device_hash
  RETURNING used_count INTO v_used;

  RETURN COALESCE(v_used, 0);
END;
$$;

-- 4. User trust & verification profile (supports zero-SMS trust + optional future phone OTP)
CREATE TABLE IF NOT EXISTS public.user_trust_profiles (
  user_id         TEXT PRIMARY KEY,
  canonical_email TEXT,
  phone_verified  BOOLEAN NOT NULL DEFAULT false,
  phone_hash      TEXT UNIQUE,
  last_device_hash TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.user_trust_profiles ENABLE ROW LEVEL SECURITY;

COMMIT;

NOTIFY pgrst, 'reload schema';
