-- Migration 012: Shareable verified "Proctored Attempt" credibility credentials
-- Security invariants:
--   - Only safe public badge metadata is stored (no email, no raw face descriptors, no webcam photos).
--   - RLS + FORCE RLS + REVOKE ALL prevents direct anon/authenticated PostgREST access.
--   - Backend service role reads/writes via /api/proctoring/credentials and /api/credentials/:shareId.

CREATE TABLE IF NOT EXISTS public.proctoring_credentials (
  share_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  exam_session_id TEXT NOT NULL,
  exam_title TEXT NOT NULL,
  subject TEXT NOT NULL DEFAULT 'General',
  score_percentage INTEGER NOT NULL CHECK (score_percentage >= 0 AND score_percentage <= 100),
  integrity_score INTEGER NOT NULL CHECK (integrity_score >= 0 AND integrity_score <= 100),
  total_violations INTEGER NOT NULL DEFAULT 0 CHECK (total_violations >= 0),
  flagged BOOLEAN NOT NULL DEFAULT FALSE,
  candidate_label TEXT NOT NULL DEFAULT 'Verified Candidate',
  proctoring_checks JSONB NOT NULL DEFAULT '{}'::jsonb,
  signature TEXT NOT NULL,
  issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_proctoring_credentials_user_issued
  ON public.proctoring_credentials (user_id, issued_at DESC);

ALTER TABLE public.proctoring_credentials ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.proctoring_credentials FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.proctoring_credentials FROM anon, authenticated;
