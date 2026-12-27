-- ============================================================================
-- DhaanyaOS Platform Admin — Migration A: Operators & 1-Year Audit Trail
-- ============================================================================
-- Creates:
--   1. public.platform_admins (SUPER_ADMIN | PLATFORM_ADMIN, separate from business_memberships)
--   2. public.platform_admin_audit_logs (immutable, ≥ 365-day retention lock under DPDP Rule 6)
--
-- Security & Compliance Guarantees:
--   * Last active SUPER_ADMIN cannot be deleted, deactivated, or demoted.
--   * Audit logs cannot be updated (immutable).
--   * Audit logs younger than 365 days cannot be deleted (DPDP Rules, 2025 Rule 6).
--   * Strict RLS enabled; only service_role (backend Express middleware after JWT check) accesses rows.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. public.platform_admins
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.platform_admins (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT,
  full_name TEXT NOT NULL CHECK (pg_catalog.char_length(pg_catalog.btrim(full_name)) >= 2),
  role TEXT NOT NULL CHECK (role IN ('SUPER_ADMIN', 'PLATFORM_ADMIN')),
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now()
);

CREATE INDEX IF NOT EXISTS idx_platform_admins_role_active
  ON public.platform_admins (role, is_active);

-- Trigger: maintain updated_at automatically
CREATE OR REPLACE FUNCTION public.touch_platform_admin_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := pg_catalog.now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_platform_admins_updated_at ON public.platform_admins;
CREATE TRIGGER trg_platform_admins_updated_at
  BEFORE UPDATE ON public.platform_admins
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_platform_admin_updated_at();

-- Trigger: prevent removing, deactivating, or demoting the final active SUPER_ADMIN
CREATE OR REPLACE FUNCTION public.prevent_last_super_admin_removal()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_remaining_super_admins INTEGER;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.role = 'SUPER_ADMIN' AND OLD.is_active THEN
      SELECT pg_catalog.count(*)::INTEGER
      INTO v_remaining_super_admins
      FROM public.platform_admins pa
      WHERE pa.role = 'SUPER_ADMIN'
        AND pa.is_active = true
        AND pa.id <> OLD.id;

      IF v_remaining_super_admins = 0 THEN
        RAISE EXCEPTION 'Cannot remove the last active SUPER_ADMIN account.'
          USING ERRCODE = '42501';
      END IF;
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.role = 'SUPER_ADMIN'
       AND OLD.is_active
       AND (NEW.role <> 'SUPER_ADMIN' OR NEW.is_active = false) THEN
      SELECT pg_catalog.count(*)::INTEGER
      INTO v_remaining_super_admins
      FROM public.platform_admins pa
      WHERE pa.role = 'SUPER_ADMIN'
        AND pa.is_active = true
        AND pa.id <> OLD.id;

      IF v_remaining_super_admins = 0 THEN
        RAISE EXCEPTION 'Cannot demote or deactivate the last active SUPER_ADMIN account.'
          USING ERRCODE = '42501';
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_platform_admins_protect_last_root ON public.platform_admins;
CREATE TRIGGER trg_platform_admins_protect_last_root
  BEFORE UPDATE OR DELETE ON public.platform_admins
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_last_super_admin_removal();

ALTER TABLE public.platform_admins ENABLE ROW LEVEL SECURITY;

-- Allow an authenticated operator only to check their own active admin row if needed
DROP POLICY IF EXISTS platform_admins_self_select ON public.platform_admins;
CREATE POLICY platform_admins_self_select
  ON public.platform_admins
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid() AND is_active = true);

REVOKE ALL ON TABLE public.platform_admins FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.platform_admins TO authenticated;
GRANT ALL ON TABLE public.platform_admins TO service_role;

-- ----------------------------------------------------------------------------
-- 2. public.platform_admin_audit_logs (Immutable + 365-Day DPDP Retention Lock)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.platform_admin_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  actor_role TEXT NOT NULL CHECK (actor_role IN ('SUPER_ADMIN', 'PLATFORM_ADMIN')),
  action TEXT NOT NULL CHECK (pg_catalog.char_length(pg_catalog.btrim(action)) > 0),
  target_type TEXT NOT NULL CHECK (pg_catalog.char_length(pg_catalog.btrim(target_type)) > 0),
  target_id TEXT,
  target_business_id UUID REFERENCES public.businesses(id) ON DELETE SET NULL,
  reason TEXT,
  diff_json JSONB,
  ip_address TEXT,
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now()
);

CREATE INDEX IF NOT EXISTS idx_platform_audit_created
  ON public.platform_admin_audit_logs (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_platform_audit_target_biz
  ON public.platform_admin_audit_logs (target_business_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_platform_audit_actor
  ON public.platform_admin_audit_logs (actor_user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_platform_audit_action
  ON public.platform_admin_audit_logs (action, created_at DESC);

-- Trigger: audit log rows are strictly append-only (no UPDATE)
CREATE OR REPLACE FUNCTION public.prevent_platform_audit_log_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'platform_admin_audit_logs entries are immutable and cannot be updated.'
    USING ERRCODE = '42501';
END;
$$;

DROP TRIGGER IF EXISTS trg_platform_audit_prevent_update ON public.platform_admin_audit_logs;
CREATE TRIGGER trg_platform_audit_prevent_update
  BEFORE UPDATE ON public.platform_admin_audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_platform_audit_log_update();

-- Trigger: enforce minimum 365-day retention under DPDP Rules, 2025 (Rule 6)
CREATE OR REPLACE FUNCTION public.enforce_platform_audit_log_retention()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF OLD.created_at > (pg_catalog.now() - INTERVAL '365 days') THEN
    RAISE EXCEPTION 'DPDP Rule 6 requires retaining platform_admin_audit_logs for at least 365 days.'
      USING ERRCODE = '42501';
  END IF;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_platform_audit_enforce_retention ON public.platform_admin_audit_logs;
CREATE TRIGGER trg_platform_audit_enforce_retention
  BEFORE DELETE ON public.platform_admin_audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_platform_audit_log_retention();

ALTER TABLE public.platform_admin_audit_logs ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.platform_admin_audit_logs FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON TABLE public.platform_admin_audit_logs TO service_role;
