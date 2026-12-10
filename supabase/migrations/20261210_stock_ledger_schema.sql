-- ============================================================================
-- DhaanyaOS Stock Ledger — Migration 1: Database Foundation
-- ============================================================================
-- Creates:
--   Core Ledger Tables:
--     1. public.stock_document_sequences
--     2. public.stock_transactions
--     3. public.stock_ledger_entries
--     4. public.warehouse_opening_stocks
--     5. public.warehouse_commodity_balances
--   Approval Workflow Tables:
--     6. public.stock_transaction_submissions
--     7. public.stock_transaction_submission_items
--     8. public.stock_transaction_reviews
--
-- Also adds the prerequisite composite unique key on public.unregistered_commodities,
-- immutability/header-protection triggers, indexes, RLS policies, and strict
-- privilege revocations (no direct writes from PUBLIC/anon/authenticated/service_role).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 0. Mandatory Prerequisite Constraint on public.unregistered_commodities
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_constraint c
    JOIN pg_catalog.pg_class cls ON cls.oid = c.conrelid
    JOIN pg_catalog.pg_namespace n ON n.oid = cls.relnamespace
    WHERE n.nspname = 'public'
      AND cls.relname = 'unregistered_commodities'
      AND c.conname = 'unique_unregistered_commodity_business_id'
  ) AND NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_constraint c
    JOIN pg_catalog.pg_class cls ON cls.oid = c.conrelid
    JOIN pg_catalog.pg_namespace n ON n.oid = cls.relnamespace
    WHERE n.nspname = 'public'
      AND cls.relname = 'unregistered_commodities'
      AND c.contype IN ('p', 'u')
      AND (
        SELECT pg_catalog.array_agg(a.attname::TEXT ORDER BY u.ord)
        FROM pg_catalog.unnest(c.conkey) WITH ORDINALITY AS u(attnum, ord)
        JOIN pg_catalog.pg_attribute a ON a.attrelid = cls.oid AND a.attnum = u.attnum
      ) = ARRAY['business_id', 'id']
  ) THEN
    ALTER TABLE public.unregistered_commodities
      ADD CONSTRAINT unique_unregistered_commodity_business_id UNIQUE (business_id, id);
  END IF;
END
$$;

-- ----------------------------------------------------------------------------
-- 1. public.stock_document_sequences
-- ----------------------------------------------------------------------------
CREATE TABLE public.stock_document_sequences (
  business_id UUID PRIMARY KEY REFERENCES public.businesses(id) ON DELETE RESTRICT,
  last_number BIGINT NOT NULL DEFAULT 0 CHECK (last_number >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now()
);

-- ----------------------------------------------------------------------------
-- 2. public.stock_transactions (Header)
-- ----------------------------------------------------------------------------
CREATE TABLE public.stock_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE RESTRICT,
  warehouse_id UUID NOT NULL,
  document_number TEXT NOT NULL,
  transaction_type TEXT NOT NULL CHECK (transaction_type IN ('OPENING', 'INWARD', 'OUTWARD', 'REVERSAL')),
  status TEXT NOT NULL DEFAULT 'POSTED' CHECK (status IN ('POSTED', 'REVERSED')),
  transaction_date DATE NOT NULL,
  reference_number TEXT,
  notes TEXT,
  idempotency_key TEXT NOT NULL,
  request_payload_hash TEXT NOT NULL,
  reverses_transaction_id UUID,
  transfer_id UUID CHECK (transfer_id IS NULL),
  created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now(),

  CONSTRAINT uq_stock_tx_biz_id UNIQUE (business_id, id),
  CONSTRAINT uq_stock_tx_biz_id_wh UNIQUE (business_id, id, warehouse_id),
  CONSTRAINT uq_stock_tx_biz_id_wh_type UNIQUE (business_id, id, warehouse_id, transaction_type),
  CONSTRAINT uq_stock_tx_doc_number UNIQUE (business_id, document_number),
  CONSTRAINT uq_stock_tx_idempotency UNIQUE (business_id, created_by, idempotency_key),

  CONSTRAINT fk_stock_tx_warehouse
    FOREIGN KEY (business_id, warehouse_id)
    REFERENCES public.warehouses(business_id, id) ON DELETE RESTRICT,
  CONSTRAINT fk_stock_tx_reverses_tx
    FOREIGN KEY (business_id, reverses_transaction_id, warehouse_id)
    REFERENCES public.stock_transactions(business_id, id, warehouse_id) ON DELETE RESTRICT,

  CONSTRAINT chk_stock_tx_reversal_ref CHECK (
    (transaction_type = 'REVERSAL' AND reverses_transaction_id IS NOT NULL)
    OR (transaction_type <> 'REVERSAL' AND reverses_transaction_id IS NULL)
  ),
  CONSTRAINT chk_stock_tx_no_self_reversal CHECK (
    reverses_transaction_id IS NULL OR reverses_transaction_id <> id
  ),
  CONSTRAINT chk_stock_tx_reversal_posted CHECK (
    transaction_type <> 'REVERSAL' OR status = 'POSTED'
  )
);

CREATE UNIQUE INDEX uq_stock_tx_reverses_tx
  ON public.stock_transactions (business_id, reverses_transaction_id)
  WHERE reverses_transaction_id IS NOT NULL;

CREATE INDEX idx_stock_tx_biz_wh_date
  ON public.stock_transactions (business_id, warehouse_id, transaction_date DESC, created_at DESC);

CREATE INDEX idx_stock_tx_biz_type_created
  ON public.stock_transactions (business_id, transaction_type, created_at DESC);

-- ----------------------------------------------------------------------------
-- 3. public.stock_ledger_entries (Strictly Immutable Detail)
-- ----------------------------------------------------------------------------
CREATE TABLE public.stock_ledger_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL,
  transaction_id UUID NOT NULL,
  warehouse_id UUID NOT NULL,
  commodity_id UUID NOT NULL,
  entry_type TEXT NOT NULL CHECK (entry_type IN ('OPENING', 'INWARD', 'OUTWARD', 'REVERSAL')),
  direction SMALLINT NOT NULL CHECK (direction IN (1, -1)),
  entered_quantity NUMERIC(12, 3) NOT NULL CHECK (entered_quantity > 0 AND entered_quantity <= 1000000.000),
  entered_unit TEXT NOT NULL CHECK (entered_unit IN ('KG', 'QUINTAL', 'METRIC_TONNE', 'BAG')),
  bag_weight_kg NUMERIC(8, 3) CHECK (bag_weight_kg IS NULL OR (bag_weight_kg > 0 AND bag_weight_kg <= 10000.000)),
  conversion_factor_to_kg NUMERIC(11, 6) NOT NULL CHECK (conversion_factor_to_kg > 0),
  quantity_kg NUMERIC(18, 3) NOT NULL CHECK (quantity_kg > 0),
  signed_quantity_kg NUMERIC(18, 3) GENERATED ALWAYS AS (quantity_kg * direction) STORED,
  reverses_entry_id UUID,
  source_unregistered_submission_id UUID,
  created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now(),

  CONSTRAINT uq_stock_ledger_biz_id UNIQUE (business_id, id),
  CONSTRAINT uq_stock_ledger_biz_id_wh_comm UNIQUE (business_id, id, warehouse_id, commodity_id),
  CONSTRAINT uq_stock_ledger_opening_bind UNIQUE (business_id, id, transaction_id, warehouse_id, commodity_id, entry_type),

  CONSTRAINT fk_stock_ledger_tx
    FOREIGN KEY (business_id, transaction_id, warehouse_id, entry_type)
    REFERENCES public.stock_transactions(business_id, id, warehouse_id, transaction_type) ON DELETE RESTRICT,
  CONSTRAINT fk_stock_ledger_warehouse
    FOREIGN KEY (business_id, warehouse_id)
    REFERENCES public.warehouses(business_id, id) ON DELETE RESTRICT,
  CONSTRAINT fk_stock_ledger_commodity
    FOREIGN KEY (business_id, commodity_id)
    REFERENCES public.business_commodities(business_id, id) ON DELETE RESTRICT,
  CONSTRAINT fk_stock_ledger_reverses_entry
    FOREIGN KEY (business_id, reverses_entry_id, warehouse_id, commodity_id)
    REFERENCES public.stock_ledger_entries(business_id, id, warehouse_id, commodity_id) ON DELETE RESTRICT,
  CONSTRAINT fk_stock_ledger_unregistered_sub
    FOREIGN KEY (business_id, source_unregistered_submission_id)
    REFERENCES public.unregistered_commodities(business_id, id) ON DELETE RESTRICT,

  CONSTRAINT chk_stock_ledger_opening_inward_dir CHECK (
    entry_type NOT IN ('OPENING', 'INWARD') OR direction = 1
  ),
  CONSTRAINT chk_stock_ledger_outward_dir CHECK (
    entry_type <> 'OUTWARD' OR direction = -1
  ),
  CONSTRAINT chk_stock_ledger_reversal_ref CHECK (
    (entry_type = 'REVERSAL' AND reverses_entry_id IS NOT NULL)
    OR (entry_type <> 'REVERSAL' AND reverses_entry_id IS NULL)
  ),
  CONSTRAINT chk_stock_ledger_no_self_reversal CHECK (
    reverses_entry_id IS NULL OR reverses_entry_id <> id
  ),
  CONSTRAINT chk_stock_ledger_unit_kg CHECK (
    entered_unit <> 'KG' OR (bag_weight_kg IS NULL AND conversion_factor_to_kg = 1.000000)
  ),
  CONSTRAINT chk_stock_ledger_unit_quintal CHECK (
    entered_unit <> 'QUINTAL' OR (bag_weight_kg IS NULL AND conversion_factor_to_kg = 100.000000)
  ),
  CONSTRAINT chk_stock_ledger_unit_mt CHECK (
    entered_unit <> 'METRIC_TONNE' OR (bag_weight_kg IS NULL AND conversion_factor_to_kg = 1000.000000)
  ),
  CONSTRAINT chk_stock_ledger_unit_bag CHECK (
    entered_unit <> 'BAG' OR (bag_weight_kg IS NOT NULL AND bag_weight_kg > 0 AND conversion_factor_to_kg = bag_weight_kg)
  ),
  CONSTRAINT chk_stock_ledger_normalized_kg CHECK (
    quantity_kg = pg_catalog.round(entered_quantity * conversion_factor_to_kg, 3)
  )
);

CREATE UNIQUE INDEX uq_stock_ledger_reverses_entry
  ON public.stock_ledger_entries (business_id, reverses_entry_id)
  WHERE reverses_entry_id IS NOT NULL;

CREATE INDEX idx_stock_ledger_biz_wh_comm
  ON public.stock_ledger_entries (business_id, warehouse_id, commodity_id, created_at DESC);

CREATE INDEX idx_stock_ledger_biz_type_created
  ON public.stock_ledger_entries (business_id, entry_type, created_at DESC);

-- ----------------------------------------------------------------------------
-- 4. public.warehouse_opening_stocks (Controlled Opening-Stock Registry)
-- ----------------------------------------------------------------------------
CREATE TABLE public.warehouse_opening_stocks (
  business_id UUID NOT NULL,
  warehouse_id UUID NOT NULL,
  commodity_id UUID NOT NULL,
  opening_transaction_id UUID NOT NULL,
  opening_entry_id UUID NOT NULL,
  opening_entry_type TEXT NOT NULL DEFAULT 'OPENING' CHECK (opening_entry_type = 'OPENING'),
  created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now(),

  PRIMARY KEY (business_id, warehouse_id, commodity_id),
  CONSTRAINT uq_opening_reg_entry UNIQUE (business_id, opening_entry_id),

  CONSTRAINT fk_opening_reg_warehouse
    FOREIGN KEY (business_id, warehouse_id)
    REFERENCES public.warehouses(business_id, id) ON DELETE RESTRICT,
  CONSTRAINT fk_opening_reg_commodity
    FOREIGN KEY (business_id, commodity_id)
    REFERENCES public.business_commodities(business_id, id) ON DELETE RESTRICT,
  CONSTRAINT fk_opening_reg_tx
    FOREIGN KEY (business_id, opening_transaction_id, warehouse_id, opening_entry_type)
    REFERENCES public.stock_transactions(business_id, id, warehouse_id, transaction_type) ON DELETE RESTRICT,
  CONSTRAINT fk_opening_reg_entry
    FOREIGN KEY (business_id, opening_entry_id, opening_transaction_id, warehouse_id, commodity_id, opening_entry_type)
    REFERENCES public.stock_ledger_entries(business_id, id, transaction_id, warehouse_id, commodity_id, entry_type) ON DELETE RESTRICT
);

CREATE INDEX idx_opening_reg_tx
  ON public.warehouse_opening_stocks (business_id, opening_transaction_id);

-- ----------------------------------------------------------------------------
-- 5. public.warehouse_commodity_balances (Materialized Balance)
-- ----------------------------------------------------------------------------
CREATE TABLE public.warehouse_commodity_balances (
  business_id UUID NOT NULL,
  warehouse_id UUID NOT NULL,
  commodity_id UUID NOT NULL,
  available_quantity_kg NUMERIC(20, 3) NOT NULL DEFAULT 0 CHECK (available_quantity_kg >= 0),
  last_ledger_entry_id UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now(),

  PRIMARY KEY (business_id, warehouse_id, commodity_id),

  CONSTRAINT fk_balance_warehouse
    FOREIGN KEY (business_id, warehouse_id)
    REFERENCES public.warehouses(business_id, id) ON DELETE RESTRICT,
  CONSTRAINT fk_balance_commodity
    FOREIGN KEY (business_id, commodity_id)
    REFERENCES public.business_commodities(business_id, id) ON DELETE RESTRICT,
  CONSTRAINT fk_balance_last_entry
    FOREIGN KEY (business_id, last_ledger_entry_id, warehouse_id, commodity_id)
    REFERENCES public.stock_ledger_entries(business_id, id, warehouse_id, commodity_id) ON DELETE RESTRICT
);

CREATE INDEX idx_balance_biz_comm
  ON public.warehouse_commodity_balances (business_id, commodity_id);

-- ----------------------------------------------------------------------------
-- 6. public.stock_transaction_submissions (Approval Workflow Header)
-- ----------------------------------------------------------------------------
CREATE TABLE public.stock_transaction_submissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE RESTRICT,
  warehouse_id UUID NOT NULL,
  transaction_type TEXT NOT NULL CHECK (transaction_type IN ('INWARD', 'OUTWARD')),
  status TEXT NOT NULL DEFAULT 'PENDING_APPROVAL' CHECK (
    status IN ('PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'WITHDRAWN')
  ),
  transaction_date DATE NOT NULL,
  reference_number TEXT,
  notes TEXT,
  idempotency_key TEXT NOT NULL,
  request_payload_hash TEXT NOT NULL,
  rejection_reason TEXT,
  approved_transaction_id UUID,
  submitted_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now(),

  CONSTRAINT uq_stock_sub_biz_id UNIQUE (business_id, id),
  CONSTRAINT uq_stock_sub_biz_id_wh UNIQUE (business_id, id, warehouse_id),
  CONSTRAINT uq_stock_sub_idempotency UNIQUE (business_id, submitted_by, idempotency_key),

  CONSTRAINT fk_stock_sub_warehouse
    FOREIGN KEY (business_id, warehouse_id)
    REFERENCES public.warehouses(business_id, id) ON DELETE RESTRICT,
  CONSTRAINT fk_stock_sub_approved_tx
    FOREIGN KEY (
      business_id,
      approved_transaction_id,
      warehouse_id,
      transaction_type
    )
    REFERENCES public.stock_transactions (
      business_id,
      id,
      warehouse_id,
      transaction_type
    )
    ON DELETE RESTRICT,

  CONSTRAINT chk_stock_sub_approved_tx CHECK (
    (status = 'APPROVED' AND approved_transaction_id IS NOT NULL)
    OR (status <> 'APPROVED' AND approved_transaction_id IS NULL)
  ),
  CONSTRAINT chk_stock_sub_rejection_reason CHECK (
    status <> 'REJECTED' OR NULLIF(pg_catalog.btrim(rejection_reason), '') IS NOT NULL
  )
);

CREATE UNIQUE INDEX uq_stock_sub_approved_tx
  ON public.stock_transaction_submissions (business_id, approved_transaction_id)
  WHERE approved_transaction_id IS NOT NULL;

CREATE INDEX idx_stock_sub_biz_status_submitted
  ON public.stock_transaction_submissions (business_id, status, submitted_at DESC);

CREATE INDEX idx_stock_sub_employee_own
  ON public.stock_transaction_submissions (business_id, submitted_by, submitted_at DESC);

-- ----------------------------------------------------------------------------
-- 7. public.stock_transaction_submission_items (Approval Workflow Lines)
-- ----------------------------------------------------------------------------
CREATE TABLE public.stock_transaction_submission_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL,
  submission_id UUID NOT NULL,
  warehouse_id UUID NOT NULL,
  commodity_id UUID NOT NULL,
  line_order INTEGER NOT NULL CHECK (line_order > 0),
  entered_quantity NUMERIC(12, 3) NOT NULL CHECK (entered_quantity > 0 AND entered_quantity <= 1000000.000),
  entered_unit TEXT NOT NULL CHECK (entered_unit IN ('KG', 'QUINTAL', 'METRIC_TONNE', 'BAG')),
  bag_weight_kg NUMERIC(8, 3) CHECK (bag_weight_kg IS NULL OR (bag_weight_kg > 0 AND bag_weight_kg <= 10000.000)),
  source_unregistered_submission_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now(),

  CONSTRAINT uq_stock_sub_item_order UNIQUE (submission_id, line_order),

  CONSTRAINT fk_stock_sub_item_submission
    FOREIGN KEY (business_id, submission_id, warehouse_id)
    REFERENCES public.stock_transaction_submissions(business_id, id, warehouse_id) ON DELETE RESTRICT,
  CONSTRAINT fk_stock_sub_item_warehouse
    FOREIGN KEY (business_id, warehouse_id)
    REFERENCES public.warehouses(business_id, id) ON DELETE RESTRICT,
  CONSTRAINT fk_stock_sub_item_commodity
    FOREIGN KEY (business_id, commodity_id)
    REFERENCES public.business_commodities(business_id, id) ON DELETE RESTRICT,
  CONSTRAINT fk_stock_sub_item_unregistered
    FOREIGN KEY (business_id, source_unregistered_submission_id)
    REFERENCES public.unregistered_commodities(business_id, id) ON DELETE RESTRICT,

  CONSTRAINT chk_stock_sub_item_bag_weight CHECK (
    (entered_unit = 'BAG' AND bag_weight_kg IS NOT NULL)
    OR (entered_unit <> 'BAG' AND bag_weight_kg IS NULL)
  )
);

-- ----------------------------------------------------------------------------
-- 8. public.stock_transaction_reviews (Append-Only Submission Audit History)
-- ----------------------------------------------------------------------------
CREATE TABLE public.stock_transaction_reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL,
  submission_id UUID NOT NULL,
  warehouse_id UUID NOT NULL,
  event_type TEXT NOT NULL CHECK (
    event_type IN ('SUBMITTED', 'EDITED', 'WITHDRAWN', 'APPROVED', 'REJECTED', 'RESTORED')
  ),
  actor_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  reason TEXT,
  before_snapshot JSONB,
  after_snapshot JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now(),

  CONSTRAINT fk_stock_review_submission
    FOREIGN KEY (business_id, submission_id, warehouse_id)
    REFERENCES public.stock_transaction_submissions(business_id, id, warehouse_id) ON DELETE RESTRICT,

  CONSTRAINT chk_stock_review_reject_reason CHECK (
    event_type <> 'REJECTED' OR NULLIF(pg_catalog.btrim(reason), '') IS NOT NULL
  )
);

CREATE INDEX idx_stock_review_sub_created
  ON public.stock_transaction_reviews (submission_id, created_at ASC);

-- ----------------------------------------------------------------------------
-- 9. Immutability & Header-Protection Triggers
-- ----------------------------------------------------------------------------

-- 9A. Reject UPDATE and DELETE on stock_ledger_entries
CREATE OR REPLACE FUNCTION public.prevent_stock_ledger_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'Posted stock_ledger_entries are immutable and cannot be updated or deleted.'
    USING ERRCODE = '42501';
END;
$$;

CREATE TRIGGER trg_stock_ledger_entries_immutable
  BEFORE UPDATE OR DELETE ON public.stock_ledger_entries
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_stock_ledger_mutation();

-- 9B. Reject DELETE on stock_transactions
CREATE OR REPLACE FUNCTION public.prevent_stock_transaction_delete()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'Posted stock_transactions headers cannot be deleted.'
    USING ERRCODE = '42501';
END;
$$;

CREATE TRIGGER trg_stock_transactions_prevent_delete
  BEFORE DELETE ON public.stock_transactions
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_stock_transaction_delete();

-- 9C. Protect stock_transactions headers: allow ONLY POSTED -> REVERSED with matching REVERSAL tx
CREATE OR REPLACE FUNCTION public.protect_stock_transaction_header()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.business_id IS DISTINCT FROM OLD.business_id
     OR NEW.warehouse_id IS DISTINCT FROM OLD.warehouse_id
     OR NEW.document_number IS DISTINCT FROM OLD.document_number
     OR NEW.transaction_type IS DISTINCT FROM OLD.transaction_type
     OR NEW.transaction_date IS DISTINCT FROM OLD.transaction_date
     OR NEW.reference_number IS DISTINCT FROM OLD.reference_number
     OR NEW.notes IS DISTINCT FROM OLD.notes
     OR NEW.idempotency_key IS DISTINCT FROM OLD.idempotency_key
     OR NEW.request_payload_hash IS DISTINCT FROM OLD.request_payload_hash
     OR NEW.reverses_transaction_id IS DISTINCT FROM OLD.reverses_transaction_id
     OR NEW.transfer_id IS DISTINCT FROM OLD.transfer_id
     OR NEW.created_by IS DISTINCT FROM OLD.created_by
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Original stock_transactions header fields are immutable after posting.'
      USING ERRCODE = '42501';
  END IF;

  IF OLD.transaction_type = 'REVERSAL' THEN
    RAISE EXCEPTION 'REVERSAL transactions cannot be modified.'
      USING ERRCODE = '42501';
  END IF;

  IF NOT (OLD.status = 'POSTED' AND NEW.status = 'REVERSED') THEN
    RAISE EXCEPTION 'Only the POSTED -> REVERSED status transition is permitted on stock_transactions.'
      USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.stock_transactions r
    WHERE r.business_id = OLD.business_id
      AND r.warehouse_id = OLD.warehouse_id
      AND r.reverses_transaction_id = OLD.id
      AND r.transaction_type = 'REVERSAL'
  ) THEN
    RAISE EXCEPTION 'Cannot mark transaction REVERSED without a matching REVERSAL transaction.'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_stock_transactions_protect_header
  BEFORE UPDATE ON public.stock_transactions
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_stock_transaction_header();

-- 9D. Reject UPDATE and DELETE on stock_transaction_reviews
CREATE OR REPLACE FUNCTION public.prevent_stock_review_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'stock_transaction_reviews are append-only and cannot be updated or deleted.'
    USING ERRCODE = '42501';
END;
$$;

CREATE TRIGGER trg_stock_transaction_reviews_immutable
  BEFORE UPDATE OR DELETE ON public.stock_transaction_reviews
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_stock_review_mutation();

-- ----------------------------------------------------------------------------
-- 10. Row-Level Security (Explicitly Enabled on All Eight Tables)
-- ----------------------------------------------------------------------------
ALTER TABLE public.stock_document_sequences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_ledger_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.warehouse_opening_stocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.warehouse_commodity_balances ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_transaction_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_transaction_submission_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_transaction_reviews ENABLE ROW LEVEL SECURITY;

-- Ledger tables: OWNER/ADMIN business-wide SELECT
CREATE POLICY stock_transactions_owner_admin_select
  ON public.stock_transactions
  FOR SELECT TO authenticated
  USING (public.has_business_role(business_id, ARRAY['OWNER', 'ADMIN']));

CREATE POLICY stock_ledger_entries_owner_admin_select
  ON public.stock_ledger_entries
  FOR SELECT TO authenticated
  USING (public.has_business_role(business_id, ARRAY['OWNER', 'ADMIN']));

CREATE POLICY warehouse_opening_stocks_owner_admin_select
  ON public.warehouse_opening_stocks
  FOR SELECT TO authenticated
  USING (public.has_business_role(business_id, ARRAY['OWNER', 'ADMIN']));

CREATE POLICY warehouse_commodity_balances_owner_admin_select
  ON public.warehouse_commodity_balances
  FOR SELECT TO authenticated
  USING (public.has_business_role(business_id, ARRAY['OWNER', 'ADMIN']));

-- Ledger tables: EMPLOYEE SELECT only for assigned ACTIVE warehouses
CREATE POLICY stock_transactions_employee_select
  ON public.stock_transactions
  FOR SELECT TO authenticated
  USING (
    public.has_business_role(public.stock_transactions.business_id, ARRAY['EMPLOYEE'])
    AND public.can_access_warehouse(public.stock_transactions.business_id, public.stock_transactions.warehouse_id)
    AND EXISTS (
      SELECT 1
      FROM public.warehouses w
      WHERE w.id = public.stock_transactions.warehouse_id
        AND w.business_id = public.stock_transactions.business_id
        AND pg_catalog.upper(w.status) = 'ACTIVE'
    )
  );

CREATE POLICY stock_ledger_entries_employee_select
  ON public.stock_ledger_entries
  FOR SELECT TO authenticated
  USING (
    public.has_business_role(public.stock_ledger_entries.business_id, ARRAY['EMPLOYEE'])
    AND public.can_access_warehouse(public.stock_ledger_entries.business_id, public.stock_ledger_entries.warehouse_id)
    AND EXISTS (
      SELECT 1
      FROM public.warehouses w
      WHERE w.id = public.stock_ledger_entries.warehouse_id
        AND w.business_id = public.stock_ledger_entries.business_id
        AND pg_catalog.upper(w.status) = 'ACTIVE'
    )
  );

CREATE POLICY warehouse_opening_stocks_employee_select
  ON public.warehouse_opening_stocks
  FOR SELECT TO authenticated
  USING (
    public.has_business_role(public.warehouse_opening_stocks.business_id, ARRAY['EMPLOYEE'])
    AND public.can_access_warehouse(public.warehouse_opening_stocks.business_id, public.warehouse_opening_stocks.warehouse_id)
    AND EXISTS (
      SELECT 1
      FROM public.warehouses w
      WHERE w.id = public.warehouse_opening_stocks.warehouse_id
        AND w.business_id = public.warehouse_opening_stocks.business_id
        AND pg_catalog.upper(w.status) = 'ACTIVE'
    )
  );

CREATE POLICY warehouse_commodity_balances_employee_select
  ON public.warehouse_commodity_balances
  FOR SELECT TO authenticated
  USING (
    public.has_business_role(public.warehouse_commodity_balances.business_id, ARRAY['EMPLOYEE'])
    AND public.can_access_warehouse(public.warehouse_commodity_balances.business_id, public.warehouse_commodity_balances.warehouse_id)
    AND EXISTS (
      SELECT 1
      FROM public.warehouses w
      WHERE w.id = public.warehouse_commodity_balances.warehouse_id
        AND w.business_id = public.warehouse_commodity_balances.business_id
        AND pg_catalog.upper(w.status) = 'ACTIVE'
    )
  );

-- Approval tables: OWNER/ADMIN business-wide SELECT
CREATE POLICY stock_submissions_owner_admin_select
  ON public.stock_transaction_submissions
  FOR SELECT TO authenticated
  USING (public.has_business_role(public.stock_transaction_submissions.business_id, ARRAY['OWNER', 'ADMIN']));

CREATE POLICY stock_submission_items_owner_admin_select
  ON public.stock_transaction_submission_items
  FOR SELECT TO authenticated
  USING (public.has_business_role(public.stock_transaction_submission_items.business_id, ARRAY['OWNER', 'ADMIN']));

CREATE POLICY stock_reviews_owner_admin_select
  ON public.stock_transaction_reviews
  FOR SELECT TO authenticated
  USING (public.has_business_role(public.stock_transaction_reviews.business_id, ARRAY['OWNER', 'ADMIN']));

-- Approval tables: EMPLOYEE SELECT only for their own submissions in assigned ACTIVE warehouses
CREATE POLICY stock_submissions_employee_select
  ON public.stock_transaction_submissions
  FOR SELECT TO authenticated
  USING (
    public.has_business_role(public.stock_transaction_submissions.business_id, ARRAY['EMPLOYEE'])
    AND public.stock_transaction_submissions.submitted_by = auth.uid()
    AND public.can_access_warehouse(public.stock_transaction_submissions.business_id, public.stock_transaction_submissions.warehouse_id)
    AND EXISTS (
      SELECT 1
      FROM public.warehouses w
      WHERE w.id = public.stock_transaction_submissions.warehouse_id
        AND w.business_id = public.stock_transaction_submissions.business_id
        AND pg_catalog.upper(w.status) = 'ACTIVE'
    )
  );

CREATE POLICY stock_submission_items_employee_select
  ON public.stock_transaction_submission_items
  FOR SELECT TO authenticated
  USING (
    public.has_business_role(public.stock_transaction_submission_items.business_id, ARRAY['EMPLOYEE'])
    AND public.can_access_warehouse(public.stock_transaction_submission_items.business_id, public.stock_transaction_submission_items.warehouse_id)
    AND EXISTS (
      SELECT 1
      FROM public.warehouses w
      WHERE w.id = public.stock_transaction_submission_items.warehouse_id
        AND w.business_id = public.stock_transaction_submission_items.business_id
        AND pg_catalog.upper(w.status) = 'ACTIVE'
    )
    AND EXISTS (
      SELECT 1
      FROM public.stock_transaction_submissions s
      WHERE s.id = public.stock_transaction_submission_items.submission_id
        AND s.business_id = public.stock_transaction_submission_items.business_id
        AND s.submitted_by = auth.uid()
    )
  );

CREATE POLICY stock_reviews_employee_select
  ON public.stock_transaction_reviews
  FOR SELECT TO authenticated
  USING (
    public.has_business_role(public.stock_transaction_reviews.business_id, ARRAY['EMPLOYEE'])
    AND public.can_access_warehouse(public.stock_transaction_reviews.business_id, public.stock_transaction_reviews.warehouse_id)
    AND EXISTS (
      SELECT 1
      FROM public.warehouses w
      WHERE w.id = public.stock_transaction_reviews.warehouse_id
        AND w.business_id = public.stock_transaction_reviews.business_id
        AND pg_catalog.upper(w.status) = 'ACTIVE'
    )
    AND EXISTS (
      SELECT 1
      FROM public.stock_transaction_submissions s
      WHERE s.id = public.stock_transaction_reviews.submission_id
        AND s.business_id = public.stock_transaction_reviews.business_id
        AND s.submitted_by = auth.uid()
    )
  );

-- ----------------------------------------------------------------------------
-- 11. Privileges (Revoke Direct Writes Everywhere; Controlled SELECT Grants)
-- ----------------------------------------------------------------------------
REVOKE ALL ON TABLE
  public.stock_document_sequences,
  public.stock_transactions,
  public.stock_ledger_entries,
  public.warehouse_opening_stocks,
  public.warehouse_commodity_balances,
  public.stock_transaction_submissions,
  public.stock_transaction_submission_items,
  public.stock_transaction_reviews
FROM PUBLIC, anon, authenticated, service_role;

GRANT SELECT ON TABLE
  public.stock_transactions,
  public.stock_ledger_entries,
  public.warehouse_opening_stocks,
  public.warehouse_commodity_balances,
  public.stock_transaction_submissions,
  public.stock_transaction_submission_items,
  public.stock_transaction_reviews
TO authenticated;
