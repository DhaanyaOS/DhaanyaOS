-- ============================================================================
-- DhaanyaOS Platform Admin — Migration B: Operations, Consent & Security Incidents
-- ============================================================================
-- Creates / extends:
--   1. public.businesses lifecycle columns (backwards-compatible 'ACTIVE' default)
--   2. public.support_inspection_grants (2h Owner opt-in read-only support view)
--   3. public.business_onboarding_codes
--   4. public.platform_settings (onboarding_gate, maintenance_mode, grievance_officer, flags)
--   5. public.business_feature_flags & public.business_quotas
--   6. public.client_feedback_reports & public.platform_error_logs (PII-scrubbed)
--   7. public.stock_report_scheduler_runs (IST cron observability)
--   8. public.security_incidents (72h DPDP Rule 7 countdown) & public.platform_announcements
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Extend public.businesses safely
-- ----------------------------------------------------------------------------
ALTER TABLE public.businesses
  ADD COLUMN IF NOT EXISTS account_status TEXT NOT NULL DEFAULT 'ACTIVE',
  ADD COLUMN IF NOT EXISTS status_reason TEXT,
  ADD COLUMN IF NOT EXISTS is_sandbox BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS internal_notes TEXT,
  ADD COLUMN IF NOT EXISTS last_activity_at TIMESTAMPTZ;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_constraint
    WHERE conname = 'chk_businesses_account_status'
  ) THEN
    ALTER TABLE public.businesses
      ADD CONSTRAINT chk_businesses_account_status
      CHECK (account_status IN ('PENDING', 'TRIAL', 'ACTIVE', 'SUSPENDED'));
  END IF;
END
$$;

CREATE INDEX IF NOT EXISTS idx_businesses_account_status
  ON public.businesses (account_status, created_at DESC);

-- ----------------------------------------------------------------------------
-- 2. public.support_inspection_grants (IT Act Sec 43 & DPDP Purpose Limitation)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.support_inspection_grants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  granted_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  reason TEXT,
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (pg_catalog.now() + INTERVAL '2 hours'),
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now(),

  CONSTRAINT chk_support_grant_expiry_window CHECK (expires_at > created_at AND expires_at <= created_at + INTERVAL '24 hours')
);

CREATE INDEX IF NOT EXISTS idx_support_grants_biz_active
  ON public.support_inspection_grants (business_id, expires_at DESC)
  WHERE revoked_at IS NULL;

ALTER TABLE public.support_inspection_grants ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS support_grants_owner_select ON public.support_inspection_grants;
CREATE POLICY support_grants_owner_select
  ON public.support_inspection_grants
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.business_memberships bm
      WHERE bm.business_id = support_inspection_grants.business_id
        AND bm.user_id = auth.uid()
        AND bm.status = 'ACTIVE'
        AND UPPER(bm.role) IN ('OWNER', 'ADMIN')
    )
  );

REVOKE ALL ON TABLE public.support_inspection_grants FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.support_inspection_grants TO authenticated;
GRANT ALL ON TABLE public.support_inspection_grants TO service_role;

-- ----------------------------------------------------------------------------
-- 3. public.business_onboarding_codes
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.business_onboarding_codes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE CHECK (pg_catalog.char_length(pg_catalog.btrim(code)) >= 4),
  label TEXT,
  max_uses INTEGER NOT NULL DEFAULT 1 CHECK (max_uses >= 1 AND max_uses <= 10000),
  uses_count INTEGER NOT NULL DEFAULT 0 CHECK (uses_count >= 0),
  expires_at TIMESTAMPTZ,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now()
);

CREATE INDEX IF NOT EXISTS idx_onboarding_codes_active
  ON public.business_onboarding_codes (is_active, created_at DESC);

ALTER TABLE public.business_onboarding_codes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.business_onboarding_codes FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.business_onboarding_codes TO service_role;

-- ----------------------------------------------------------------------------
-- 4. public.platform_settings
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.platform_settings (
  key TEXT PRIMARY KEY,
  value_json JSONB NOT NULL,
  updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now()
);

ALTER TABLE public.platform_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.platform_settings FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.platform_settings TO service_role;

INSERT INTO public.platform_settings (key, value_json)
VALUES
  ('onboarding_gate', '{"requireCode": false, "publicRegistrationEnabled": true}'::JSONB),
  ('maintenance_mode', '{"enabled": false, "message": "", "minAppVersion": "1.1.0"}'::JSONB),
  ('grievance_officer', '{"name": "Platform Founder — DhaanyaOS", "email": "grievance@dhaanyaos.in", "designation": "Grievance Officer — DhaanyaOS"}'::JSONB),
  ('global_feature_flags', '{"clientFeedback": true, "supportConsentToggle": true}'::JSONB)
ON CONFLICT (key) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 5. public.business_feature_flags & public.business_quotas
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.business_feature_flags (
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  flag_key TEXT NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT false,
  updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now(),
  PRIMARY KEY (business_id, flag_key)
);

CREATE TABLE IF NOT EXISTS public.business_quotas (
  business_id UUID PRIMARY KEY REFERENCES public.businesses(id) ON DELETE CASCADE,
  max_warehouses INTEGER CHECK (max_warehouses IS NULL OR max_warehouses >= 1),
  max_employees INTEGER CHECK (max_employees IS NULL OR max_employees >= 1),
  max_daily_submissions INTEGER CHECK (max_daily_submissions IS NULL OR max_daily_submissions >= 1),
  updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now()
);

ALTER TABLE public.business_feature_flags ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.business_quotas ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.business_feature_flags, public.business_quotas FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.business_feature_flags, public.business_quotas TO service_role;

-- ----------------------------------------------------------------------------
-- 6. public.client_feedback_reports & public.platform_error_logs
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.client_feedback_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID REFERENCES public.businesses(id) ON DELETE SET NULL,
  reporter_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  reporter_role TEXT,
  category TEXT NOT NULL DEFAULT 'BUG' CHECK (category IN ('BUG', 'FEATURE', 'UX', 'OTHER')),
  message TEXT NOT NULL CHECK (pg_catalog.char_length(pg_catalog.btrim(message)) >= 3),
  route TEXT,
  app_version TEXT,
  language TEXT,
  theme TEXT,
  viewport TEXT,
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'IN_PROGRESS', 'RESOLVED')),
  admin_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now()
);

CREATE INDEX IF NOT EXISTS idx_feedback_status_created
  ON public.client_feedback_reports (status, created_at DESC);

CREATE TABLE IF NOT EXISTS public.platform_error_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source TEXT NOT NULL CHECK (source IN ('API', 'WEB', 'SCHEDULER')),
  route TEXT,
  error_code TEXT,
  sanitized_message TEXT NOT NULL,
  business_id UUID REFERENCES public.businesses(id) ON DELETE SET NULL,
  app_version TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now()
);

CREATE INDEX IF NOT EXISTS idx_error_logs_source_created
  ON public.platform_error_logs (source, created_at DESC);

ALTER TABLE public.client_feedback_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_error_logs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.client_feedback_reports, public.platform_error_logs FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.client_feedback_reports, public.platform_error_logs TO service_role;

-- ----------------------------------------------------------------------------
-- 7. public.stock_report_scheduler_runs
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.stock_report_scheduler_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  frequency TEXT NOT NULL CHECK (frequency IN ('DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY')),
  trigger_type TEXT NOT NULL CHECK (trigger_type IN ('SCHEDULED', 'STARTUP_CATCHUP', 'MANUAL_ADMIN_RERUN')),
  business_id UUID REFERENCES public.businesses(id) ON DELETE SET NULL,
  status TEXT NOT NULL CHECK (status IN ('SUCCESS', 'FAILED', 'SKIPPED')),
  error_summary TEXT,
  duration_ms INTEGER CHECK (duration_ms IS NULL OR duration_ms >= 0),
  triggered_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now()
);

CREATE INDEX IF NOT EXISTS idx_scheduler_runs_created
  ON public.stock_report_scheduler_runs (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_scheduler_runs_status_freq
  ON public.stock_report_scheduler_runs (status, frequency, created_at DESC);

ALTER TABLE public.stock_report_scheduler_runs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.stock_report_scheduler_runs FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.stock_report_scheduler_runs TO service_role;

-- ----------------------------------------------------------------------------
-- 8. public.security_incidents (72-Hour Rule) & public.platform_announcements
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.security_incidents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  severity TEXT NOT NULL CHECK (severity IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
  title TEXT NOT NULL CHECK (pg_catalog.char_length(pg_catalog.btrim(title)) >= 3),
  summary TEXT NOT NULL CHECK (pg_catalog.char_length(pg_catalog.btrim(summary)) >= 5),
  affected_scope TEXT NOT NULL CHECK (affected_scope IN ('ALL_BUSINESSES', 'SELECTED_BUSINESSES')),
  affected_business_ids UUID[] NOT NULL DEFAULT ARRAY[]::UUID[],
  notify_owners BOOLEAN NOT NULL DEFAULT false,
  status TEXT NOT NULL DEFAULT 'INVESTIGATING' CHECK (status IN ('INVESTIGATING', 'NOTIFIED', 'CONTAINED', 'CLOSED')),
  reported_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now(),
  notified_at TIMESTAMPTZ,
  dpb_notification_due_at TIMESTAMPTZ NOT NULL DEFAULT (pg_catalog.now() + INTERVAL '72 hours'),
  created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now()
);

-- Keep dpb_notification_due_at synced to reported_at + 72 hours cleanly without non-immutable generated expressions
CREATE OR REPLACE FUNCTION public.sync_security_incident_deadlines()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.reported_at IS NULL THEN
    NEW.reported_at := pg_catalog.now();
  END IF;
  NEW.dpb_notification_due_at := NEW.reported_at + INTERVAL '72 hours';
  NEW.updated_at := pg_catalog.now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_security_incidents_sync ON public.security_incidents;
CREATE TRIGGER trg_security_incidents_sync
  BEFORE INSERT OR UPDATE ON public.security_incidents
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_security_incident_deadlines();

CREATE TABLE IF NOT EXISTS public.platform_announcements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title_i18n JSONB NOT NULL,
  body_i18n JSONB NOT NULL,
  tone TEXT NOT NULL DEFAULT 'INFO' CHECK (tone IN ('INFO', 'WARNING', 'CRITICAL')),
  target_roles TEXT[] NOT NULL DEFAULT ARRAY['OWNER', 'EMPLOYEE']::TEXT[],
  is_active BOOLEAN NOT NULL DEFAULT true,
  starts_at TIMESTAMPTZ,
  ends_at TIMESTAMPTZ,
  created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now()
);

CREATE INDEX IF NOT EXISTS idx_security_incidents_status
  ON public.security_incidents (status, reported_at DESC);

CREATE INDEX IF NOT EXISTS idx_platform_announcements_active
  ON public.platform_announcements (is_active, created_at DESC);

ALTER TABLE public.security_incidents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_announcements ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.security_incidents, public.platform_announcements FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.security_incidents, public.platform_announcements TO service_role;
