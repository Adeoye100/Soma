-- 011: Enable Row-Level Security (RLS) and revoke direct PostgREST access
-- on proctoring biometric/violation tables and legacy tables (SEC-006).
-- All access to these tables is performed exclusively by the Clerk-authenticated
-- Node.js backend via Supabase service_role (which bypasses RLS safely).

ALTER TABLE IF EXISTS public.user_face_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.proctoring_violations ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.extraction_cache ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.user_quotas ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.api_usage ENABLE ROW LEVEL SECURITY;

-- Enforce RLS even for table owners if ever queried outside service_role
ALTER TABLE IF EXISTS public.user_face_profiles FORCE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.proctoring_violations FORCE ROW LEVEL SECURITY;

-- Revoke direct PostgREST access for public anon and authenticated JWT roles
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'user_face_profiles',
    'proctoring_violations',
    'extraction_cache',
    'user_quotas',
    'api_usage'
  ]
  LOOP
    IF to_regclass('public.' || tbl) IS NOT NULL THEN
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon, authenticated', tbl);
    END IF;
  END LOOP;
END $$;
