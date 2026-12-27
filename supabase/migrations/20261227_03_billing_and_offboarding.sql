-- ============================================================================
-- DhaanyaOS Platform Admin — Migration C: Billing, GST Ledger & DPDP Purge
-- ============================================================================
-- Creates:
--   1. public.subscription_plans & public.business_subscriptions
--   2. public.gst_payment_ledger (decoupled from businesses CASCADE; ≥ 8-year lock)
--   3. Guarded workspace purge support on immutable stock triggers +
--      public.admin_purge_business_workspace(p_business_id UUID)
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. public.subscription_plans & public.business_subscriptions
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.subscription_plans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE CHECK (code IN ('TESTING', 'STARTER', 'GROWTH', 'ENTERPRISE')),
  name TEXT NOT NULL,
  max_warehouses INTEGER CHECK (max_warehouses IS NULL OR max_warehouses >= 1),
  max_employees INTEGER CHECK (max_employees IS NULL OR max_employees >= 1),
  price_inr_monthly NUMERIC(10, 2) NOT NULL DEFAULT 0 CHECK (price_inr_monthly >= 0),
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now()
);

INSERT INTO public.subscription_plans (code, name, max_warehouses, max_employees, price_inr_monthly, is_active)
VALUES
  ('TESTING', 'Pilot / Client Testing', 5, 15, 0, true),
  ('STARTER', 'Starter Mill Plan', 3, 10, 999, true),
  ('GROWTH', 'Growth Multi-Warehouse', 15, 50, 2499, true),
  ('ENTERPRISE', 'Enterprise Custom', NULL, NULL, 4999, true)
ON CONFLICT (code) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.business_subscriptions (
  business_id UUID PRIMARY KEY REFERENCES public.businesses(id) ON DELETE CASCADE,
  plan_id UUID NOT NULL REFERENCES public.subscription_plans(id) ON DELETE RESTRICT,
  status TEXT NOT NULL DEFAULT 'TRIAL' CHECK (status IN ('TRIAL', 'ACTIVE', 'GRACE', 'EXPIRED')),
  trial_ends_at TIMESTAMPTZ,
  current_period_ends_at TIMESTAMPTZ,
  updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now()
);

ALTER TABLE public.subscription_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.business_subscriptions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.subscription_plans, public.business_subscriptions FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.subscription_plans, public.business_subscriptions TO service_role;

-- ----------------------------------------------------------------------------
-- 2. public.gst_payment_ledger (Statutory Tax Records — Decoupled from Purge)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.gst_payment_ledger (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id_ref UUID,
  billing_legal_name TEXT NOT NULL CHECK (pg_catalog.char_length(pg_catalog.btrim(billing_legal_name)) >= 2),
  gstin TEXT,
  invoice_number TEXT NOT NULL UNIQUE,
  amount_inr NUMERIC(12, 2) NOT NULL CHECK (amount_inr >= 0),
  gst_amount_inr NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (gst_amount_inr >= 0),
  payment_mode TEXT NOT NULL CHECK (payment_mode IN ('UPI', 'NEFT_RTGS', 'CHEQUE', 'CASH', 'GATEWAY')),
  reference_id TEXT,
  paid_at TIMESTAMPTZ NOT NULL,
  period_start DATE NOT NULL,
  period_end DATE NOT NULL,
  retain_until DATE NOT NULL,
  recorded_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now(),

  CONSTRAINT chk_gst_ledger_period CHECK (period_end >= period_start)
);

CREATE INDEX IF NOT EXISTS idx_gst_ledger_paid_at
  ON public.gst_payment_ledger (paid_at DESC);

CREATE INDEX IF NOT EXISTS idx_gst_ledger_biz_ref
  ON public.gst_payment_ledger (business_id_ref, paid_at DESC);

CREATE OR REPLACE FUNCTION public.sync_gst_payment_retention()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.retain_until IS NULL THEN
    NEW.retain_until := ((NEW.paid_at AT TIME ZONE 'Asia/Kolkata')::DATE + INTERVAL '8 years')::DATE;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_gst_payment_sync_retention ON public.gst_payment_ledger;
CREATE TRIGGER trg_gst_payment_sync_retention
  BEFORE INSERT ON public.gst_payment_ledger
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_gst_payment_retention();

CREATE OR REPLACE FUNCTION public.enforce_gst_payment_retention()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF pg_catalog.current_date < OLD.retain_until THEN
    RAISE EXCEPTION 'Statutory Indian GST/tax billing records cannot be deleted before retain_until (%).', OLD.retain_until
      USING ERRCODE = '42501';
  END IF;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_gst_payment_enforce_retention ON public.gst_payment_ledger;
CREATE TRIGGER trg_gst_payment_enforce_retention
  BEFORE DELETE ON public.gst_payment_ledger
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_gst_payment_retention();

ALTER TABLE public.gst_payment_ledger ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.gst_payment_ledger FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.gst_payment_ledger TO service_role;

-- ----------------------------------------------------------------------------
-- 3. Guarded Immutability Bypass + admin_purge_business_workspace(UUID)
-- ----------------------------------------------------------------------------
-- Allows DELETE ONLY when transaction-local GUC dhaanyaos.allow_workspace_purge='on'
-- is set inside service_role-only public.admin_purge_business_workspace(UUID).
CREATE OR REPLACE FUNCTION public.prevent_stock_ledger_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'DELETE'
     AND pg_catalog.current_setting('dhaanyaos.allow_workspace_purge', true) = 'on' THEN
    RETURN OLD;
  END IF;

  RAISE EXCEPTION 'Posted stock_ledger_entries are immutable and cannot be updated or deleted.'
    USING ERRCODE = '42501';
END;
$$;

CREATE OR REPLACE FUNCTION public.prevent_stock_transaction_delete()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF pg_catalog.current_setting('dhaanyaos.allow_workspace_purge', true) = 'on' THEN
    RETURN OLD;
  END IF;

  RAISE EXCEPTION 'Posted stock_transactions headers cannot be deleted.'
    USING ERRCODE = '42501';
END;
$$;

CREATE OR REPLACE FUNCTION public.prevent_stock_review_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'DELETE'
     AND pg_catalog.current_setting('dhaanyaos.allow_workspace_purge', true) = 'on' THEN
    RETURN OLD;
  END IF;

  RAISE EXCEPTION 'stock_transaction_reviews are append-only and cannot be updated or deleted.'
    USING ERRCODE = '42501';
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_purge_business_workspace(p_business_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_business_name TEXT;
  v_member_user_ids UUID[];
  v_orphan_user_ids UUID[];
BEGIN
  IF p_business_id IS NULL THEN
    RAISE EXCEPTION 'p_business_id is required.' USING ERRCODE = '22023';
  END IF;

  SELECT b.name
  INTO v_business_name
  FROM public.businesses b
  WHERE b.id = p_business_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Business % not found.', p_business_id USING ERRCODE = 'P0002';
  END IF;

  SELECT pg_catalog.array_agg(DISTINCT bm.user_id)
  INTO v_member_user_ids
  FROM public.business_memberships bm
  WHERE bm.business_id = p_business_id;

  -- Enable transaction-local purge permission for immutable ledger triggers
  PERFORM pg_catalog.set_config('dhaanyaos.allow_workspace_purge', 'on', true);

  -- 1. Stock revision & approval children
  IF pg_catalog.to_regclass('public.stock_submission_edit_revisions') IS NOT NULL THEN
    DELETE FROM public.stock_submission_edit_revisions WHERE business_id = p_business_id;
  END IF;

  IF pg_catalog.to_regclass('public.stock_transaction_reviews') IS NOT NULL THEN
    DELETE FROM public.stock_transaction_reviews WHERE business_id = p_business_id;
  END IF;

  IF pg_catalog.to_regclass('public.stock_transaction_submission_items') IS NOT NULL THEN
    DELETE FROM public.stock_transaction_submission_items WHERE business_id = p_business_id;
  END IF;

  IF pg_catalog.to_regclass('public.stock_transaction_submissions') IS NOT NULL THEN
    DELETE FROM public.stock_transaction_submissions WHERE business_id = p_business_id;
  END IF;

  -- 2. Materialized balances & opening stocks (must precede ledger/tx/warehouses/commodities)
  IF pg_catalog.to_regclass('public.warehouse_opening_stocks') IS NOT NULL THEN
    DELETE FROM public.warehouse_opening_stocks WHERE business_id = p_business_id;
  END IF;

  IF pg_catalog.to_regclass('public.warehouse_commodity_balances') IS NOT NULL THEN
    DELETE FROM public.warehouse_commodity_balances WHERE business_id = p_business_id;
  END IF;

  -- 3. Self-referencing ledger entries & reversal tx chains
  IF pg_catalog.to_regclass('public.stock_ledger_entries') IS NOT NULL THEN
    DELETE FROM public.stock_ledger_entries WHERE business_id = p_business_id AND reverses_entry_id IS NOT NULL;
    DELETE FROM public.stock_ledger_entries WHERE business_id = p_business_id;
  END IF;

  IF pg_catalog.to_regclass('public.stock_transactions') IS NOT NULL THEN
    DELETE FROM public.stock_transactions WHERE business_id = p_business_id AND reverses_transaction_id IS NOT NULL;
    DELETE FROM public.stock_transactions WHERE business_id = p_business_id;
  END IF;

  IF pg_catalog.to_regclass('public.stock_document_sequences') IS NOT NULL THEN
    DELETE FROM public.stock_document_sequences WHERE business_id = p_business_id;
  END IF;

  IF pg_catalog.to_regclass('public.stock_reports') IS NOT NULL THEN
    DELETE FROM public.stock_reports WHERE business_id = p_business_id;
  END IF;

  -- 4. Commodity & warehouse metadata
  IF pg_catalog.to_regclass('public.unregistered_commodities') IS NOT NULL THEN
    DELETE FROM public.unregistered_commodities WHERE business_id = p_business_id;
  END IF;

  IF pg_catalog.to_regclass('public.warehouse_commodities') IS NOT NULL THEN
    DELETE FROM public.warehouse_commodities WHERE business_id = p_business_id;
  END IF;

  IF pg_catalog.to_regclass('public.business_warehouse_assignments') IS NOT NULL THEN
    DELETE FROM public.business_warehouse_assignments WHERE business_id = p_business_id;
  END IF;

  IF pg_catalog.to_regclass('public.warehouse_assignments') IS NOT NULL THEN
    DELETE FROM public.warehouse_assignments WHERE business_id = p_business_id;
  END IF;

  -- 5. Invitations & sequences
  IF pg_catalog.to_regclass('public.business_invitation_secrets') IS NOT NULL THEN
    DELETE FROM public.business_invitation_secrets bis
    USING public.business_invitations bi
    WHERE bis.invitation_id = bi.id AND bi.business_id = p_business_id;
  END IF;

  IF pg_catalog.to_regclass('public.business_invitations') IS NOT NULL THEN
    DELETE FROM public.business_invitations WHERE business_id = p_business_id;
  END IF;

  IF pg_catalog.to_regclass('public.business_warehouse_sequences') IS NOT NULL THEN
    DELETE FROM public.business_warehouse_sequences WHERE business_id = p_business_id;
  END IF;

  IF pg_catalog.to_regclass('public.business_employee_sequences') IS NOT NULL THEN
    DELETE FROM public.business_employee_sequences WHERE business_id = p_business_id;
  END IF;

  DELETE FROM public.warehouses WHERE business_id = p_business_id;
  DELETE FROM public.business_commodities WHERE business_id = p_business_id;
  DELETE FROM public.business_memberships WHERE business_id = p_business_id;

  -- Note: gst_payment_ledger has no FK cascade and remains untouched (8-yr tax retention).
  -- Note: platform_admin_audit_logs references businesses with ON DELETE SET NULL (1-yr DPDP retention).
  DELETE FROM public.businesses WHERE id = p_business_id;

  -- Identify client-only user accounts eligible for auth.users + user_profiles cleanup
  SELECT pg_catalog.array_agg(u_id)
  INTO v_orphan_user_ids
  FROM pg_catalog.unnest(pg_catalog.coalesce(v_member_user_ids, ARRAY[]::UUID[])) AS u_id
  WHERE NOT EXISTS (
    SELECT 1 FROM public.business_memberships bm WHERE bm.user_id = u_id
  )
    AND NOT EXISTS (
    SELECT 1 FROM public.platform_admins pa WHERE pa.user_id = u_id
  );

  IF pg_catalog.array_length(v_orphan_user_ids, 1) > 0
     AND pg_catalog.to_regclass('public.user_profiles') IS NOT NULL THEN
    DELETE FROM public.user_profiles WHERE id = ANY(v_orphan_user_ids);
  END IF;

  RETURN pg_catalog.jsonb_build_object(
    'purgedBusinessId', p_business_id,
    'purgedBusinessName', v_business_name,
    'orphanUserIds', pg_catalog.coalesce(v_orphan_user_ids, ARRAY[]::UUID[])
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_purge_business_workspace(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_purge_business_workspace(UUID) TO service_role;
