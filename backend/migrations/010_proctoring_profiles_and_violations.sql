-- 010: Face Recognition Enrollment & Exam Proctoring Violations
-- Stores only 128-dimension numeric face embeddings (never raw webcam photos)
-- and owner-scoped exam integrity violation events.

CREATE TABLE IF NOT EXISTS user_face_profiles (
  user_id TEXT PRIMARY KEY,
  descriptor JSONB NOT NULL,
  consent_accepted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS proctoring_violations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  exam_session_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  violation_type TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'medium',
  reason TEXT NOT NULL DEFAULT '',
  face_count INTEGER NOT NULL DEFAULT 0,
  duration_seconds INTEGER NOT NULL DEFAULT 0,
  logged_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Ensure legacy proctoring_violations tables gain the owner-scoped columns cleanly
ALTER TABLE proctoring_violations
  ADD COLUMN IF NOT EXISTS user_id TEXT,
  ADD COLUMN IF NOT EXISTS violation_type TEXT DEFAULT 'NO_FACE',
  ADD COLUMN IF NOT EXISTS severity TEXT DEFAULT 'medium',
  ADD COLUMN IF NOT EXISTS reason TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS duration_seconds INTEGER DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_proctoring_violations_owner_session
  ON proctoring_violations (user_id, exam_session_id, logged_at);

-- Lock down direct PostgREST access: all reads/writes go through the backend service_role
ALTER TABLE IF EXISTS public.user_face_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.proctoring_violations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.user_face_profiles FROM anon, authenticated;
REVOKE ALL ON TABLE public.proctoring_violations FROM anon, authenticated;
