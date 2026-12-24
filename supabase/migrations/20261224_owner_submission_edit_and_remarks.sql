-- ============================================================================
-- Migration: Owner Submission Editing, Verification Remarks & 12 AM IST Cutoff
-- ============================================================================
-- Features:
--   1. Owners/Admins can edit employee stock submissions (everything except
--      transaction_date and timestamps) while PENDING_APPROVAL (auto-verifying
--      on save) OR while APPROVED before 12:00 AM IST of the next day after
--      verification (daily report cutoff).
--   2. Owners/Admins can include an optional remark while verifying or editing.
--   3. Preserves immutable stock_ledger_entries & stock_transactions guarantees:
--      editing an already-APPROVED submission safely posts a REVERSAL of the
--      superseded transaction and posts the corrected replacement transaction,
--      recording the revision link in public.stock_submission_edit_revisions.
--   4. Appends 'OWNER_EDITED' review records with before_snapshot & after_snapshot
--      so UI/history can display the "Edited by Owner" tag and field-level diffs.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Extend stock_transaction_submissions with Owner Edit & Verification Metadata
-- ---------------------------------------------------------------------------
ALTER TABLE public.stock_transaction_submissions
  ADD COLUMN IF NOT EXISTS edited_by_owner BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS last_edited_by UUID REFERENCES auth.users(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS last_edited_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS owner_remark TEXT,
  ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ;

-- Backfill verified_at for existing APPROVED submissions using their posted transaction timestamp
UPDATE public.stock_transaction_submissions s
SET verified_at = COALESCE(tx.created_at, s.updated_at)
FROM public.stock_transactions tx
WHERE s.business_id = tx.business_id
  AND s.approved_transaction_id = tx.id
  AND s.status = 'APPROVED'
  AND s.verified_at IS NULL;

UPDATE public.stock_transaction_submissions
SET verified_at = updated_at
WHERE status = 'APPROVED'
  AND verified_at IS NULL;

-- Backfill owner_remark if not set
ALTER TABLE public.stock_transaction_submissions
  DROP CONSTRAINT IF EXISTS chk_stock_sub_owner_remark_len;

ALTER TABLE public.stock_transaction_submissions
  ADD CONSTRAINT chk_stock_sub_owner_remark_len
    CHECK (owner_remark IS NULL OR pg_catalog.char_length(owner_remark) <= 2000);

-- ---------------------------------------------------------------------------
-- 2. Allow Submission Warehouse Updates Without Breaking Append-Only Review History
-- ---------------------------------------------------------------------------
ALTER TABLE public.stock_transaction_reviews
  DROP CONSTRAINT IF EXISTS fk_stock_review_submission;

ALTER TABLE public.stock_transaction_reviews
  ADD CONSTRAINT fk_stock_review_submission
    FOREIGN KEY (business_id, submission_id)
    REFERENCES public.stock_transaction_submissions(business_id, id)
    ON DELETE RESTRICT;

-- Allow OWNER_EDITED alongside existing review event types (and restore chk_stock_review_reject_reason safely)
DO $$
DECLARE
  v_row RECORD;
BEGIN
  FOR v_row IN
    SELECT c.conname
    FROM pg_catalog.pg_constraint c
    JOIN pg_catalog.pg_class cls ON cls.oid = c.conrelid
    JOIN pg_catalog.pg_namespace n ON n.oid = cls.relnamespace
    WHERE n.nspname = 'public'
      AND cls.relname = 'stock_transaction_reviews'
      AND c.contype = 'c'
      AND (
        c.conname = 'stock_transaction_reviews_event_type_check'
        OR c.conname = 'chk_stock_review_event_type'
        OR pg_catalog.pg_get_constraintdef(c.oid) ILIKE '%SUBMITTED%'
      )
  LOOP
    EXECUTE pg_catalog.format(
      'ALTER TABLE public.stock_transaction_reviews DROP CONSTRAINT IF EXISTS %I',
      v_row.conname
    );
  END LOOP;
END
$$;

ALTER TABLE public.stock_transaction_reviews
  DROP CONSTRAINT IF EXISTS chk_stock_review_event_type;

ALTER TABLE public.stock_transaction_reviews
  ADD CONSTRAINT chk_stock_review_event_type CHECK (
    event_type IN ('SUBMITTED', 'EDITED', 'OWNER_EDITED', 'WITHDRAWN', 'APPROVED', 'REJECTED', 'RESTORED')
  );

ALTER TABLE public.stock_transaction_reviews
  DROP CONSTRAINT IF EXISTS chk_stock_review_reject_reason;

ALTER TABLE public.stock_transaction_reviews
  ADD CONSTRAINT chk_stock_review_reject_reason CHECK (
    event_type <> 'REJECTED' OR NULLIF(pg_catalog.btrim(reason), '') IS NOT NULL
  );

-- Ensure employees can still read their own submissions/items/reviews even if an owner moved the warehouse
DROP POLICY IF EXISTS stock_submissions_employee_select ON public.stock_transaction_submissions;
CREATE POLICY stock_submissions_employee_select
  ON public.stock_transaction_submissions
  FOR SELECT TO authenticated
  USING (
    public.has_business_role(public.stock_transaction_submissions.business_id, ARRAY['EMPLOYEE'])
    AND public.stock_transaction_submissions.submitted_by = auth.uid()
    AND (
      public.stock_transaction_submissions.edited_by_owner = TRUE
      OR (
        public.can_access_warehouse(public.stock_transaction_submissions.business_id, public.stock_transaction_submissions.warehouse_id)
        AND EXISTS (
          SELECT 1
          FROM public.warehouses w
          WHERE w.id = public.stock_transaction_submissions.warehouse_id
            AND w.business_id = public.stock_transaction_submissions.business_id
            AND pg_catalog.upper(w.status) = 'ACTIVE'
        )
      )
    )
  );

DROP POLICY IF EXISTS stock_submission_items_employee_select ON public.stock_transaction_submission_items;
CREATE POLICY stock_submission_items_employee_select
  ON public.stock_transaction_submission_items
  FOR SELECT TO authenticated
  USING (
    public.has_business_role(public.stock_transaction_submission_items.business_id, ARRAY['EMPLOYEE'])
    AND EXISTS (
      SELECT 1
      FROM public.stock_transaction_submissions s
      WHERE s.id = public.stock_transaction_submission_items.submission_id
        AND s.business_id = public.stock_transaction_submission_items.business_id
        AND s.submitted_by = auth.uid()
        AND (
          s.edited_by_owner = TRUE
          OR (
            public.can_access_warehouse(public.stock_transaction_submission_items.business_id, public.stock_transaction_submission_items.warehouse_id)
            AND EXISTS (
              SELECT 1
              FROM public.warehouses w
              WHERE w.id = public.stock_transaction_submission_items.warehouse_id
                AND w.business_id = public.stock_transaction_submission_items.business_id
                AND pg_catalog.upper(w.status) = 'ACTIVE'
            )
          )
        )
    )
  );

DROP POLICY IF EXISTS stock_reviews_employee_select ON public.stock_transaction_reviews;
CREATE POLICY stock_reviews_employee_select
  ON public.stock_transaction_reviews
  FOR SELECT TO authenticated
  USING (
    public.has_business_role(public.stock_transaction_reviews.business_id, ARRAY['EMPLOYEE'])
    AND EXISTS (
      SELECT 1
      FROM public.stock_transaction_submissions s
      WHERE s.id = public.stock_transaction_reviews.submission_id
        AND s.business_id = public.stock_transaction_reviews.business_id
        AND s.submitted_by = auth.uid()
        AND (
          s.edited_by_owner = TRUE
          OR (
            public.can_access_warehouse(public.stock_transaction_reviews.business_id, public.stock_transaction_reviews.warehouse_id)
            AND EXISTS (
              SELECT 1
              FROM public.warehouses w
              WHERE w.id = public.stock_transaction_reviews.warehouse_id
                AND w.business_id = public.stock_transaction_reviews.business_id
                AND pg_catalog.upper(w.status) = 'ACTIVE'
            )
          )
        )
    )
  );

-- ---------------------------------------------------------------------------
-- 3. Edit Revision Link Table (Superseded + Reversal Pairs for Clean History & Reports)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.stock_submission_edit_revisions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE RESTRICT,
  submission_id UUID NOT NULL,
  superseded_transaction_id UUID NOT NULL,
  reversal_transaction_id UUID NOT NULL,
  actor_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now(),

  CONSTRAINT uq_sub_edit_rev_superseded UNIQUE (business_id, superseded_transaction_id),
  CONSTRAINT uq_sub_edit_rev_reversal UNIQUE (business_id, reversal_transaction_id),
  CONSTRAINT fk_sub_edit_rev_submission
    FOREIGN KEY (business_id, submission_id)
    REFERENCES public.stock_transaction_submissions(business_id, id) ON DELETE RESTRICT,
  CONSTRAINT fk_sub_edit_rev_superseded_tx
    FOREIGN KEY (business_id, superseded_transaction_id)
    REFERENCES public.stock_transactions(business_id, id) ON DELETE RESTRICT,
  CONSTRAINT fk_sub_edit_rev_reversal_tx
    FOREIGN KEY (business_id, reversal_transaction_id)
    REFERENCES public.stock_transactions(business_id, id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_sub_edit_rev_biz_sub
  ON public.stock_submission_edit_revisions (business_id, submission_id, created_at DESC);

ALTER TABLE public.stock_submission_edit_revisions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS sub_edit_revisions_owner_admin_select ON public.stock_submission_edit_revisions;
CREATE POLICY sub_edit_revisions_owner_admin_select
  ON public.stock_submission_edit_revisions
  FOR SELECT TO authenticated
  USING (public.has_business_role(public.stock_submission_edit_revisions.business_id, ARRAY['OWNER', 'ADMIN']));

DROP POLICY IF EXISTS sub_edit_revisions_employee_select ON public.stock_submission_edit_revisions;
CREATE POLICY sub_edit_revisions_employee_select
  ON public.stock_submission_edit_revisions
  FOR SELECT TO authenticated
  USING (
    public.has_business_role(public.stock_submission_edit_revisions.business_id, ARRAY['EMPLOYEE'])
    AND EXISTS (
      SELECT 1
      FROM public.stock_transaction_submissions s
      WHERE s.id = public.stock_submission_edit_revisions.submission_id
        AND s.business_id = public.stock_submission_edit_revisions.business_id
        AND s.submitted_by = auth.uid()
    )
  );

REVOKE ALL ON TABLE public.stock_submission_edit_revisions FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.stock_submission_edit_revisions TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. Update approve_stock_transaction_submission to support Optional Owner Remark
--    and record verified_at timestamp
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.approve_stock_transaction_submission(UUID, JSONB);
DROP FUNCTION IF EXISTS public.approve_stock_transaction_submission(UUID, JSONB, TEXT);

CREATE OR REPLACE FUNCTION public.approve_stock_transaction_submission(
  p_submission_id UUID,
  p_price_overrides JSONB DEFAULT NULL,
  p_remark TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor_id UUID;
  v_submission public.stock_transaction_submissions;
  v_submitter_role TEXT;
  v_warehouse_status TEXT;
  v_item_count INTEGER;
  v_item RECORD;
  v_override JSONB;
  v_override_id_text TEXT;
  v_override_id UUID;
  v_price_text TEXT;
  v_price_num NUMERIC;
  v_price_per_unit NUMERIC(18, 4);
  v_price_unit TEXT;
  v_has_weight_override BOOLEAN;
  v_actual_weight_text TEXT;
  v_actual_weight_num NUMERIC;
  v_actual_weight NUMERIC(12, 3);
  v_actual_weight_unit TEXT;
  v_commodity_active BOOLEAN;
  v_source_row public.unregistered_commodities;
  v_remark TEXT;
  v_now TIMESTAMPTZ;
  v_before_snapshot JSONB;
  v_after_snapshot JSONB;
  v_items_json JSONB;
  v_post_payload JSONB;
  v_post_payload_hash TEXT;
  v_post_result JSONB;
  v_transaction JSONB;
  v_transaction_id UUID;
BEGIN
  v_actor_id := auth.uid();
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  IF p_submission_id IS NULL THEN
    RAISE EXCEPTION 'submission_id is required.' USING ERRCODE = '22023';
  END IF;

  v_remark := NULLIF(pg_catalog.btrim(p_remark), '');
  IF v_remark IS NOT NULL AND pg_catalog.char_length(v_remark) > 2000 THEN
    RAISE EXCEPTION 'Owner remark must not exceed 2000 characters.' USING ERRCODE = '22023';
  END IF;

  SELECT s.*
  INTO v_submission
  FROM public.stock_transaction_submissions s
  WHERE s.id = p_submission_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Submission not found.' USING ERRCODE = 'P0002';
  END IF;

  IF NOT COALESCE(
    public.has_business_role(v_submission.business_id, ARRAY['OWNER', 'ADMIN']),
    FALSE
  ) THEN
    RAISE EXCEPTION 'Only ACTIVE OWNER and ADMIN members can approve stock submissions.'
      USING ERRCODE = '42501';
  END IF;

  IF v_submission.status = 'APPROVED' AND v_submission.approved_transaction_id IS NOT NULL THEN
    SELECT pg_catalog.to_jsonb(t)
    INTO v_transaction
    FROM public.stock_transactions t
    WHERE t.business_id = v_submission.business_id
      AND t.id = v_submission.approved_transaction_id;

    SELECT COALESCE(
      pg_catalog.jsonb_agg(pg_catalog.to_jsonb(i) ORDER BY i.line_order),
      '[]'::JSONB
    )
    INTO v_items_json
    FROM public.stock_transaction_submission_items i
    WHERE i.business_id = v_submission.business_id
      AND i.submission_id = v_submission.id;

    RETURN pg_catalog.jsonb_build_object(
      'idempotentReplay', TRUE,
      'submission', pg_catalog.to_jsonb(v_submission),
      'transaction', v_transaction,
      'items', v_items_json
    );
  END IF;

  IF v_submission.status <> 'PENDING_APPROVAL' THEN
    RAISE EXCEPTION 'Only PENDING_APPROVAL submissions can be approved.'
      USING ERRCODE = '55000';
  END IF;

  SELECT pg_catalog.upper(bm.role::TEXT)
  INTO v_submitter_role
  FROM public.business_memberships bm
  WHERE bm.business_id = v_submission.business_id
    AND bm.user_id = v_submission.submitted_by
    AND pg_catalog.upper(bm.status::TEXT) = 'ACTIVE'
  FOR SHARE;

  IF v_submitter_role IS DISTINCT FROM 'EMPLOYEE' THEN
    RAISE EXCEPTION 'The submitter must have an active EMPLOYEE membership.'
      USING ERRCODE = '42501';
  END IF;

  SELECT w.status
  INTO v_warehouse_status
  FROM public.warehouses w
  WHERE w.id = v_submission.warehouse_id
    AND w.business_id = v_submission.business_id
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Submission warehouse was not found in its business.'
      USING ERRCODE = 'P0002';
  END IF;
  IF pg_catalog.upper(COALESCE(v_warehouse_status, '')) <> 'ACTIVE' THEN
    RAISE EXCEPTION 'Only ACTIVE warehouses can receive approved stock.'
      USING ERRCODE = '22023';
  END IF;

  PERFORM 1
  FROM public.warehouse_assignments wa
  WHERE wa.business_id = v_submission.business_id
    AND wa.user_id = v_submission.submitted_by
    AND wa.warehouse_id = v_submission.warehouse_id
    AND pg_catalog.upper(wa.status::TEXT) = 'ACTIVE'
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'The submitter no longer has an active assignment to this warehouse.'
      USING ERRCODE = '42501';
  END IF;

  PERFORM 1
  FROM public.stock_transaction_submission_items i
  WHERE i.business_id = v_submission.business_id
    AND i.submission_id = v_submission.id
    AND i.warehouse_id = v_submission.warehouse_id
  ORDER BY i.line_order
  FOR UPDATE;
  GET DIAGNOSTICS v_item_count = ROW_COUNT;

  IF v_item_count = 0 THEN
    RAISE EXCEPTION 'Submission must contain at least one item.' USING ERRCODE = '22023';
  END IF;
  IF v_item_count > 200 THEN
    RAISE EXCEPTION 'Submission cannot contain more than 200 line items.' USING ERRCODE = '22023';
  END IF;

  IF p_price_overrides IS NOT NULL THEN
    IF pg_catalog.jsonb_typeof(p_price_overrides) IS DISTINCT FROM 'array' THEN
      RAISE EXCEPTION 'price_overrides must be a JSON array.' USING ERRCODE = '22023';
    END IF;

    DROP TABLE IF EXISTS pg_temp.tmp_approve_stock_prices;
    CREATE TEMP TABLE tmp_approve_stock_prices (
      submission_item_id UUID PRIMARY KEY,
      price_per_unit NUMERIC(18, 4),
      price_unit TEXT,
      has_weight_override BOOLEAN NOT NULL DEFAULT FALSE,
      actual_weight NUMERIC(12, 3),
      actual_weight_unit TEXT
    ) ON COMMIT DROP;

    FOR v_override IN
      SELECT elem.value
      FROM pg_catalog.jsonb_array_elements(p_price_overrides) AS elem(value)
    LOOP
      IF pg_catalog.jsonb_typeof(v_override) IS DISTINCT FROM 'object' THEN
        RAISE EXCEPTION 'Each override must be a JSON object.' USING ERRCODE = '22023';
      END IF;

      v_override_id_text := NULLIF(pg_catalog.btrim(v_override->>'submission_item_id'), '');
      IF v_override_id_text IS NULL
         OR v_override_id_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
        RAISE EXCEPTION 'Invalid submission_item_id in override.' USING ERRCODE = '22023';
      END IF;
      v_override_id := v_override_id_text::UUID;
      IF EXISTS (
        SELECT 1
        FROM pg_temp.tmp_approve_stock_prices p
        WHERE p.submission_item_id = v_override_id
      ) THEN
        RAISE EXCEPTION 'Duplicate submission_item_id in overrides.' USING ERRCODE = '22023';
      END IF;

      v_price_text := NULLIF(pg_catalog.btrim(v_override->>'price_per_unit'), '');
      v_price_unit := NULLIF(pg_catalog.upper(pg_catalog.btrim(v_override->>'price_unit')), '');
      IF (v_price_text IS NULL) <> (v_price_unit IS NULL) THEN
        RAISE EXCEPTION 'price_per_unit and price_unit must both be provided or both be NULL.' USING ERRCODE = '22023';
      END IF;
      IF v_price_text IS NULL THEN
        IF (v_override->'price_per_unit') IS NOT NULL
           AND pg_catalog.jsonb_typeof(v_override->'price_per_unit') <> 'null' THEN
          RAISE EXCEPTION 'price_per_unit must be a positive decimal with at most 4 decimal places.' USING ERRCODE = '22023';
        END IF;
        v_price_per_unit := NULL;
        v_price_unit := NULL;
      ELSE
        IF pg_catalog.jsonb_typeof(v_override->'price_per_unit') NOT IN ('number', 'string')
           OR v_price_text !~ '^[0-9]+(\.[0-9]{1,4})?$' THEN
          RAISE EXCEPTION 'price_per_unit must be a positive decimal with at most 4 decimal places.' USING ERRCODE = '22023';
        END IF;
        IF v_price_unit NOT IN ('KG', 'QUINTAL', 'METRIC_TONNE', 'BAG') THEN
          RAISE EXCEPTION 'Invalid price_unit in override.' USING ERRCODE = '22023';
        END IF;
        v_price_num := v_price_text::NUMERIC;
        IF v_price_num <= 0 OR v_price_num > 99999999999999.9999 THEN
          RAISE EXCEPTION 'price_per_unit must fit NUMERIC(18,4) and be greater than zero.' USING ERRCODE = '22023';
        END IF;
        v_price_per_unit := v_price_num::NUMERIC(18, 4);
      END IF;

      v_has_weight_override := (v_override ? 'actual_weight') OR (v_override ? 'actual_weight_unit');
      IF v_has_weight_override THEN
        v_actual_weight_text := NULLIF(pg_catalog.btrim(v_override->>'actual_weight'), '');
        v_actual_weight_unit := NULLIF(pg_catalog.upper(pg_catalog.btrim(v_override->>'actual_weight_unit')), '');
        IF (v_actual_weight_text IS NULL) <> (v_actual_weight_unit IS NULL) THEN
          RAISE EXCEPTION 'actual_weight and actual_weight_unit must both be provided or both be NULL.' USING ERRCODE = '22023';
        END IF;
        IF v_actual_weight_text IS NULL THEN
          IF (v_override->'actual_weight') IS NOT NULL
             AND pg_catalog.jsonb_typeof(v_override->'actual_weight') <> 'null' THEN
            RAISE EXCEPTION 'actual_weight must be a positive decimal with at most 3 decimal places.' USING ERRCODE = '22023';
          END IF;
          v_actual_weight := NULL;
          v_actual_weight_unit := NULL;
        ELSE
          IF pg_catalog.jsonb_typeof(v_override->'actual_weight') NOT IN ('number', 'string')
             OR v_actual_weight_text !~ '^[0-9]+(\.[0-9]{1,3})?$' THEN
            RAISE EXCEPTION 'actual_weight must be a positive decimal with at most 3 decimal places.' USING ERRCODE = '22023';
          END IF;
          IF v_actual_weight_unit NOT IN ('KG', 'QUINTAL', 'METRIC_TONNE') THEN
            RAISE EXCEPTION 'actual_weight_unit must be KG, QUINTAL, or METRIC_TONNE.' USING ERRCODE = '22023';
          END IF;
          v_actual_weight_num := v_actual_weight_text::NUMERIC;
          IF v_actual_weight_num <= 0 OR v_actual_weight_num > 1000000.000 THEN
            RAISE EXCEPTION 'actual_weight must be > 0 and <= 1,000,000.' USING ERRCODE = '22023';
          END IF;
          v_actual_weight := v_actual_weight_num::NUMERIC(12, 3);
        END IF;
      ELSE
        v_actual_weight := NULL;
        v_actual_weight_unit := NULL;
      END IF;

      INSERT INTO pg_temp.tmp_approve_stock_prices (
        submission_item_id, price_per_unit, price_unit,
        has_weight_override, actual_weight, actual_weight_unit
      )
      VALUES (
        v_override_id, v_price_per_unit, v_price_unit,
        v_has_weight_override, v_actual_weight, v_actual_weight_unit
      );
    END LOOP;

    IF (SELECT pg_catalog.count(*) FROM pg_temp.tmp_approve_stock_prices) <> v_item_count
       OR EXISTS (
         SELECT 1
         FROM public.stock_transaction_submission_items i
         LEFT JOIN pg_temp.tmp_approve_stock_prices p
           ON p.submission_item_id = i.id
         WHERE i.business_id = v_submission.business_id
           AND i.submission_id = v_submission.id
           AND i.warehouse_id = v_submission.warehouse_id
           AND p.submission_item_id IS NULL
       )
       OR EXISTS (
         SELECT 1
         FROM pg_temp.tmp_approve_stock_prices p
         LEFT JOIN public.stock_transaction_submission_items i
           ON i.id = p.submission_item_id
          AND i.business_id = v_submission.business_id
          AND i.submission_id = v_submission.id
          AND i.warehouse_id = v_submission.warehouse_id
         WHERE i.id IS NULL
       ) THEN
      RAISE EXCEPTION 'Overrides must contain exactly one entry for every submission item.' USING ERRCODE = '22023';
    END IF;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.stock_transaction_submission_items i
    WHERE i.business_id = v_submission.business_id
      AND i.submission_id = v_submission.id
      AND i.warehouse_id = v_submission.warehouse_id
      AND (
        i.line_order <= 0
        OR i.entered_quantity <= 0
        OR i.entered_quantity > 1000000.000
        OR i.entered_unit NOT IN ('KG', 'QUINTAL', 'METRIC_TONNE', 'BAG')
        OR (i.entered_unit = 'BAG' AND (
          i.bag_weight_kg IS NULL
          OR i.bag_weight_kg <= 0
          OR i.bag_weight_kg > 10000.000
        ))
        OR (i.entered_unit <> 'BAG' AND i.bag_weight_kg IS NOT NULL)
        OR ((i.actual_weight IS NULL) <> (i.actual_weight_unit IS NULL))
        OR (i.actual_weight IS NOT NULL AND (
          i.actual_weight <= 0
          OR i.actual_weight > 1000000.000
          OR i.actual_weight_unit NOT IN ('KG', 'QUINTAL', 'METRIC_TONNE')
        ))
        OR ((i.price_per_unit IS NULL) <> (i.price_unit IS NULL))
        OR (i.price_per_unit IS NOT NULL AND (
          i.price_per_unit <= 0
          OR i.price_unit NOT IN ('KG', 'QUINTAL', 'METRIC_TONNE', 'BAG')
        ))
      )
  ) THEN
    RAISE EXCEPTION 'Stored submission items failed validation.' USING ERRCODE = '22023';
  END IF;

  FOR v_item IN
    SELECT DISTINCT i.commodity_id
    FROM public.stock_transaction_submission_items i
    WHERE i.business_id = v_submission.business_id
      AND i.submission_id = v_submission.id
      AND i.warehouse_id = v_submission.warehouse_id
    ORDER BY i.commodity_id
  LOOP
    SELECT bc.is_active
    INTO v_commodity_active
    FROM public.business_commodities bc
    WHERE bc.id = v_item.commodity_id
      AND bc.business_id = v_submission.business_id
    FOR SHARE;

    IF NOT FOUND OR NOT COALESCE(v_commodity_active, FALSE) THEN
      RAISE EXCEPTION 'Commodity % is missing or inactive.', v_item.commodity_id
        USING ERRCODE = '22023';
    END IF;

    PERFORM 1
    FROM public.warehouse_commodities wc
    WHERE wc.business_id = v_submission.business_id
      AND wc.warehouse_id = v_submission.warehouse_id
      AND wc.commodity_id = v_item.commodity_id
    FOR SHARE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Commodity % is no longer assigned to this warehouse.', v_item.commodity_id
        USING ERRCODE = '22023';
    END IF;
  END LOOP;

  FOR v_item IN
    SELECT i.line_order, i.commodity_id, i.source_unregistered_submission_id
    FROM public.stock_transaction_submission_items i
    WHERE i.business_id = v_submission.business_id
      AND i.submission_id = v_submission.id
      AND i.warehouse_id = v_submission.warehouse_id
      AND i.source_unregistered_submission_id IS NOT NULL
    ORDER BY i.line_order
  LOOP
    SELECT uc.*
    INTO v_source_row
    FROM public.unregistered_commodities uc
    WHERE uc.id = v_item.source_unregistered_submission_id
      AND uc.business_id = v_submission.business_id
    FOR SHARE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Mapped source submission at line % was not found in this business.', v_item.line_order
        USING ERRCODE = '22023';
    END IF;
    IF v_source_row.warehouse_id <> v_submission.warehouse_id THEN
      RAISE EXCEPTION 'Mapped source submission at line % belongs to another warehouse.', v_item.line_order
        USING ERRCODE = '22023';
    END IF;
    IF pg_catalog.upper(COALESCE(v_source_row.status::TEXT, '')) <> 'MAPPED' THEN
      RAISE EXCEPTION 'Source submission at line % must have status MAPPED.', v_item.line_order
        USING ERRCODE = '22023';
    END IF;
    IF v_source_row.resolved_commodity_id IS DISTINCT FROM v_item.commodity_id THEN
      RAISE EXCEPTION 'Source submission at line % does not resolve to commodity %.',
        v_item.line_order, v_item.commodity_id
        USING ERRCODE = '22023';
    END IF;
  END LOOP;

  v_before_snapshot := pg_catalog.jsonb_build_object(
    'submission', pg_catalog.to_jsonb(v_submission),
    'items', COALESCE(
      (
        SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(i) ORDER BY i.line_order)
        FROM public.stock_transaction_submission_items i
        WHERE i.business_id = v_submission.business_id
          AND i.submission_id = v_submission.id
      ),
      '[]'::JSONB
    )
  );

  IF p_price_overrides IS NOT NULL THEN
    UPDATE public.stock_transaction_submission_items i
    SET
      price_per_unit = p.price_per_unit,
      price_unit = p.price_unit,
      actual_weight = CASE WHEN p.has_weight_override THEN p.actual_weight ELSE i.actual_weight END,
      actual_weight_unit = CASE WHEN p.has_weight_override THEN p.actual_weight_unit ELSE i.actual_weight_unit END
    FROM pg_temp.tmp_approve_stock_prices p
    WHERE i.business_id = v_submission.business_id
      AND i.submission_id = v_submission.id
      AND i.warehouse_id = v_submission.warehouse_id
      AND i.id = p.submission_item_id;
  END IF;

  -- Validate every final item through compute_stock_weights before posting
  FOR v_item IN
    SELECT i.entered_quantity, i.entered_unit, i.bag_weight_kg, i.actual_weight, i.actual_weight_unit
    FROM public.stock_transaction_submission_items i
    WHERE i.business_id = v_submission.business_id
      AND i.submission_id = v_submission.id
      AND i.warehouse_id = v_submission.warehouse_id
    ORDER BY i.line_order
  LOOP
    PERFORM public.compute_stock_weights(
      v_item.entered_quantity,
      v_item.entered_unit,
      v_item.bag_weight_kg,
      v_item.actual_weight,
      v_item.actual_weight_unit
    );
  END LOOP;

  SELECT pg_catalog.jsonb_agg(
    pg_catalog.jsonb_build_object(
      'commodity_id', i.commodity_id,
      'entered_quantity', i.entered_quantity,
      'entered_unit', i.entered_unit,
      'bag_weight_kg', i.bag_weight_kg,
      'source_unregistered_submission_id', i.source_unregistered_submission_id
    ) || pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object(
      'price_per_unit', i.price_per_unit,
      'price_unit', i.price_unit,
      'actual_weight', i.actual_weight,
      'actual_weight_unit', i.actual_weight_unit
    )) ORDER BY i.line_order
  )
  INTO v_items_json
  FROM public.stock_transaction_submission_items i
  WHERE i.business_id = v_submission.business_id
    AND i.submission_id = v_submission.id
    AND i.warehouse_id = v_submission.warehouse_id;

  v_post_payload := pg_catalog.jsonb_build_object(
    'business_id', v_submission.business_id,
    'warehouse_id', v_submission.warehouse_id,
    'transaction_type', v_submission.transaction_type,
    'transaction_date', v_submission.transaction_date,
    'reference_number', v_submission.reference_number,
    'notes', v_submission.notes,
    'items', v_items_json
  ) || pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object(
    'vehicle_number', v_submission.vehicle_number,
    'sender_name', v_submission.sender_name,
    'sender_city', v_submission.sender_city,
    'receiver_name', v_submission.receiver_name,
    'receiver_city', v_submission.receiver_city
  ));
  v_post_payload_hash := pg_catalog.encode(
    pg_catalog.sha256(pg_catalog.convert_to(v_post_payload::TEXT, 'UTF8')),
    'hex'
  );

  v_post_result := public.post_stock_transaction(
    v_submission.business_id,
    v_submission.warehouse_id,
    v_submission.transaction_type,
    v_submission.transaction_date,
    v_submission.reference_number,
    v_submission.notes,
    'submission-approval:' || v_submission.id::TEXT || ':' || COALESCE(v_submission.last_edited_at::TEXT, 'init'),
    v_post_payload_hash,
    v_items_json,
    v_submission.vehicle_number,
    v_submission.sender_name,
    v_submission.sender_city,
    v_submission.receiver_name,
    v_submission.receiver_city
  );

  IF COALESCE((v_post_result->>'idempotentReplay')::BOOLEAN, FALSE) THEN
    RAISE EXCEPTION 'Pending submission approval cannot reuse an existing stock transaction.'
      USING ERRCODE = 'P0409';
  END IF;

  v_transaction := v_post_result->'transaction';
  IF v_transaction IS NULL OR v_transaction->>'id' IS NULL THEN
    RAISE EXCEPTION 'Posting RPC returned no transaction.' USING ERRCODE = '22023';
  END IF;
  v_transaction_id := (v_transaction->>'id')::UUID;

  v_now := pg_catalog.clock_timestamp();

  UPDATE public.stock_transaction_submissions s
  SET
    status = 'APPROVED',
    approved_transaction_id = v_transaction_id,
    verified_at = COALESCE(s.verified_at, v_now),
    owner_remark = COALESCE(v_remark, s.owner_remark),
    updated_at = GREATEST(v_now, s.updated_at + INTERVAL '1 microsecond'),
    rejection_reason = NULL
  WHERE s.business_id = v_submission.business_id
    AND s.id = v_submission.id
  RETURNING s.* INTO v_submission;

  v_after_snapshot := pg_catalog.jsonb_build_object(
    'submission', pg_catalog.to_jsonb(v_submission),
    'items', COALESCE(
      (
        SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(i) ORDER BY i.line_order)
        FROM public.stock_transaction_submission_items i
        WHERE i.business_id = v_submission.business_id
          AND i.submission_id = v_submission.id
      ),
      '[]'::JSONB
    )
  );

  INSERT INTO public.stock_transaction_reviews (
    business_id, submission_id, warehouse_id, event_type, actor_user_id, reason,
    before_snapshot, after_snapshot
  )
  VALUES (
    v_submission.business_id, v_submission.id, v_submission.warehouse_id, 'APPROVED', v_actor_id, v_remark,
    v_before_snapshot, v_after_snapshot
  );

  RETURN pg_catalog.jsonb_build_object(
    'idempotentReplay', COALESCE((v_post_result->>'idempotentReplay')::BOOLEAN, FALSE),
    'submission', pg_catalog.to_jsonb(v_submission),
    'transaction', v_transaction,
    'items', v_after_snapshot->'items'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.approve_stock_transaction_submission(UUID, JSONB, TEXT)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.approve_stock_transaction_submission(UUID, JSONB, TEXT)
  TO authenticated;

-- ---------------------------------------------------------------------------
-- 5. Create Internal Helper to Reverse a Superseded Approved Transaction
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._internal_reverse_transaction_for_owner_edit(
  p_old_tx_id UUID,
  p_business_id UUID,
  p_actor_id UUID,
  p_rev_token TEXT,
  p_today_ist DATE,
  p_notes TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_old_tx public.stock_transactions;
  v_next_doc_num BIGINT;
  v_rev_doc_number TEXT;
  v_rev_tx_id UUID;
  v_entry RECORD;
  v_bal RECORD;
  v_curr_bal_kg NUMERIC(20, 3);
  v_new_bal_kg NUMERIC;
  v_rev_direction SMALLINT;
  v_inserted_entry_id UUID;
  v_curr_comm UUID := NULL;
  v_last_entry_id UUID := NULL;
  v_payload_hash TEXT;
BEGIN
  SELECT st.*
  INTO v_old_tx
  FROM public.stock_transactions st
  WHERE st.id = p_old_tx_id
    AND st.business_id = p_business_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Approved transaction not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_old_tx.status <> 'POSTED' THEN
    RAISE EXCEPTION 'This verified submission transaction has already been reversed.'
      USING ERRCODE = '55000';
  END IF;

  INSERT INTO public.stock_document_sequences (business_id, last_number, updated_at)
  VALUES (p_business_id, 0, pg_catalog.now())
  ON CONFLICT (business_id) DO NOTHING;

  UPDATE public.stock_document_sequences
  SET
    last_number = last_number + 1,
    updated_at = pg_catalog.now()
  WHERE business_id = p_business_id
  RETURNING last_number INTO v_next_doc_num;

  v_rev_doc_number := 'STK-' ||
    CASE
      WHEN v_next_doc_num < 1000000 THEN pg_catalog.lpad(v_next_doc_num::TEXT, 6, '0')
      ELSE v_next_doc_num::TEXT
    END;

  v_payload_hash := pg_catalog.encode(
    pg_catalog.sha256(pg_catalog.convert_to('owner-edit-rev:' || p_old_tx_id::TEXT || ':' || p_rev_token, 'UTF8')),
    'hex'
  );

  INSERT INTO public.stock_transactions (
    business_id,
    warehouse_id,
    document_number,
    transaction_type,
    status,
    transaction_date,
    reference_number,
    notes,
    vehicle_number,
    sender_name,
    sender_city,
    receiver_name,
    receiver_city,
    idempotency_key,
    request_payload_hash,
    reverses_transaction_id,
    transfer_id,
    created_by
  )
  VALUES (
    p_business_id,
    v_old_tx.warehouse_id,
    v_rev_doc_number,
    'REVERSAL',
    'POSTED',
    p_today_ist,
    v_old_tx.reference_number,
    COALESCE(p_notes, 'Superseded by owner edit'),
    v_old_tx.vehicle_number,
    v_old_tx.sender_name,
    v_old_tx.sender_city,
    v_old_tx.receiver_name,
    v_old_tx.receiver_city,
    'owner-edit-rev:' || p_old_tx_id::TEXT || ':' || p_rev_token,
    v_payload_hash,
    v_old_tx.id,
    NULL,
    p_actor_id
  )
  RETURNING id INTO v_rev_tx_id;

  UPDATE public.stock_transactions
  SET status = 'REVERSED'
  WHERE id = v_old_tx.id
    AND business_id = p_business_id;

  -- Validate and lock balances in deterministic commodity_id order
  FOR v_bal IN
    SELECT
      sle.commodity_id,
      pg_catalog.sum(-sle.signed_quantity_kg) AS net_rev_delta_kg
    FROM public.stock_ledger_entries sle
    WHERE sle.business_id = p_business_id
      AND sle.transaction_id = v_old_tx.id
    GROUP BY sle.commodity_id
    ORDER BY sle.commodity_id ASC
  LOOP
    INSERT INTO public.warehouse_commodity_balances (
      business_id, warehouse_id, commodity_id, available_quantity_kg, updated_at
    )
    VALUES (p_business_id, v_old_tx.warehouse_id, v_bal.commodity_id, 0, pg_catalog.now())
    ON CONFLICT (business_id, warehouse_id, commodity_id) DO NOTHING;

    SELECT b.available_quantity_kg
    INTO v_curr_bal_kg
    FROM public.warehouse_commodity_balances b
    WHERE b.business_id = p_business_id
      AND b.warehouse_id = v_old_tx.warehouse_id
      AND b.commodity_id = v_bal.commodity_id
    FOR UPDATE;

    v_new_bal_kg := v_curr_bal_kg + v_bal.net_rev_delta_kg;
    IF v_new_bal_kg < 0 THEN
      RAISE EXCEPTION 'Insufficient stock to reverse prior entry for commodity %. Available: % kg, reversal requires % kg.',
        v_bal.commodity_id, v_curr_bal_kg, (-v_bal.net_rev_delta_kg)
        USING ERRCODE = 'P0422';
    END IF;
  END LOOP;

  -- Insert opposite ledger entries and update balances
  FOR v_entry IN
    SELECT sle.*
    FROM public.stock_ledger_entries sle
    WHERE sle.business_id = p_business_id
      AND sle.transaction_id = v_old_tx.id
    ORDER BY sle.commodity_id ASC, sle.id ASC
  LOOP
    IF v_curr_comm IS NOT NULL AND v_curr_comm <> v_entry.commodity_id THEN
      UPDATE public.warehouse_commodity_balances b
      SET
        available_quantity_kg = b.available_quantity_kg + (
          SELECT pg_catalog.sum(-sle2.signed_quantity_kg)::NUMERIC(20, 3)
          FROM public.stock_ledger_entries sle2
          WHERE sle2.business_id = p_business_id
            AND sle2.transaction_id = v_old_tx.id
            AND sle2.commodity_id = v_curr_comm
        ),
        last_ledger_entry_id = v_last_entry_id,
        updated_at = pg_catalog.now()
      WHERE b.business_id = p_business_id
        AND b.warehouse_id = v_old_tx.warehouse_id
        AND b.commodity_id = v_curr_comm;
    END IF;

    v_rev_direction := (-v_entry.direction)::SMALLINT;

    INSERT INTO public.stock_ledger_entries (
      business_id,
      transaction_id,
      warehouse_id,
      commodity_id,
      entry_type,
      direction,
      entered_quantity,
      entered_unit,
      bag_weight_kg,
      actual_weight,
      actual_weight_unit,
      actual_weight_kg,
      price_per_unit,
      price_unit,
      conversion_factor_to_kg,
      quantity_kg,
      reverses_entry_id,
      source_unregistered_submission_id,
      created_by
    )
    VALUES (
      p_business_id,
      v_rev_tx_id,
      v_old_tx.warehouse_id,
      v_entry.commodity_id,
      'REVERSAL',
      v_rev_direction,
      v_entry.entered_quantity,
      v_entry.entered_unit,
      v_entry.bag_weight_kg,
      v_entry.actual_weight,
      v_entry.actual_weight_unit,
      v_entry.actual_weight_kg,
      v_entry.price_per_unit,
      v_entry.price_unit,
      v_entry.conversion_factor_to_kg,
      v_entry.quantity_kg,
      v_entry.id,
      v_entry.source_unregistered_submission_id,
      p_actor_id
    )
    RETURNING id INTO v_inserted_entry_id;

    v_curr_comm := v_entry.commodity_id;
    v_last_entry_id := v_inserted_entry_id;
  END LOOP;

  IF v_curr_comm IS NOT NULL THEN
    UPDATE public.warehouse_commodity_balances b
    SET
      available_quantity_kg = b.available_quantity_kg + (
        SELECT pg_catalog.sum(-sle2.signed_quantity_kg)::NUMERIC(20, 3)
        FROM public.stock_ledger_entries sle2
        WHERE sle2.business_id = p_business_id
          AND sle2.transaction_id = v_old_tx.id
          AND sle2.commodity_id = v_curr_comm
      ),
      last_ledger_entry_id = v_last_entry_id,
      updated_at = pg_catalog.now()
    WHERE b.business_id = p_business_id
      AND b.warehouse_id = v_old_tx.warehouse_id
      AND b.commodity_id = v_curr_comm;
  END IF;

  RETURN v_rev_tx_id;
END;
$$;

REVOKE ALL ON FUNCTION public._internal_reverse_transaction_for_owner_edit(UUID, UUID, UUID, TEXT, DATE, TEXT)
  FROM PUBLIC, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 6. Create owner_edit_stock_transaction_submission RPC
--    Allows OWNER/ADMIN to edit PENDING_APPROVAL (auto-verifies) or
--    APPROVED before 12:00 AM IST of the verification day.
--    All fields except transaction_date and timestamps may be edited.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.owner_edit_stock_transaction_submission(
  p_submission_id UUID,
  p_expected_updated_at TIMESTAMPTZ,
  p_warehouse_id UUID,
  p_transaction_type TEXT,
  p_items JSONB,
  p_reference_number TEXT DEFAULT NULL,
  p_notes TEXT DEFAULT NULL,
  p_vehicle_number TEXT DEFAULT NULL,
  p_sender_name TEXT DEFAULT NULL,
  p_sender_city TEXT DEFAULT NULL,
  p_receiver_name TEXT DEFAULT NULL,
  p_receiver_city TEXT DEFAULT NULL,
  p_remark TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor_id UUID;
  v_submission public.stock_transaction_submissions;
  v_old_tx public.stock_transactions;
  v_was_approved BOOLEAN;
  v_now TIMESTAMPTZ;
  v_today_ist DATE;
  v_verified_ts TIMESTAMPTZ;
  v_verified_ist_date DATE;
  v_warehouse_status TEXT;
  v_new_tx_type TEXT;
  v_reference_number TEXT;
  v_notes TEXT;
  v_vehicle_number TEXT;
  v_sender_name TEXT;
  v_sender_city TEXT;
  v_receiver_name TEXT;
  v_receiver_city TEXT;
  v_remark TEXT;
  v_item RECORD;
  v_commodity_id_text TEXT;
  v_commodity_id UUID;
  v_quantity_text TEXT;
  v_quantity_num NUMERIC;
  v_quantity NUMERIC(12, 3);
  v_unit TEXT;
  v_bag_weight_text TEXT;
  v_bag_weight_num NUMERIC;
  v_bag_weight NUMERIC(8, 3);
  v_actual_weight_text TEXT;
  v_actual_weight_num NUMERIC;
  v_actual_weight NUMERIC(12, 3);
  v_actual_weight_unit TEXT;
  v_price_text TEXT;
  v_price_num NUMERIC;
  v_price_per_unit NUMERIC(18, 4);
  v_price_unit TEXT;
  v_source_id_text TEXT;
  v_source_id UUID;
  v_commodity_active BOOLEAN;
  v_source_status TEXT;
  v_source_commodity_id UUID;
  v_before_snapshot JSONB;
  v_after_snapshot JSONB;
  v_items_json JSONB;
  v_post_payload JSONB;
  v_post_payload_hash TEXT;
  v_rev_token TEXT;
  v_rev_tx_id UUID;
  v_post_result JSONB;
  v_new_tx JSONB;
  v_new_tx_id UUID;
  v_reverse_first BOOLEAN;
BEGIN
  v_actor_id := auth.uid();
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  IF p_submission_id IS NULL OR p_expected_updated_at IS NULL OR p_warehouse_id IS NULL THEN
    RAISE EXCEPTION 'submission_id, expected_updated_at, and warehouse_id are required.'
      USING ERRCODE = '22023';
  END IF;

  v_new_tx_type := pg_catalog.upper(pg_catalog.btrim(COALESCE(p_transaction_type, '')));
  IF v_new_tx_type NOT IN ('INWARD', 'OUTWARD') THEN
    RAISE EXCEPTION 'transaction_type must be INWARD or OUTWARD.' USING ERRCODE = '22023';
  END IF;

  v_remark := NULLIF(pg_catalog.btrim(p_remark), '');
  IF v_remark IS NOT NULL AND pg_catalog.char_length(v_remark) > 2000 THEN
    RAISE EXCEPTION 'Owner remark must not exceed 2000 characters.' USING ERRCODE = '22023';
  END IF;

  SELECT s.*
  INTO v_submission
  FROM public.stock_transaction_submissions s
  WHERE s.id = p_submission_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Submission not found.' USING ERRCODE = 'P0002';
  END IF;

  IF NOT COALESCE(
    public.has_business_role(v_submission.business_id, ARRAY['OWNER', 'ADMIN']),
    FALSE
  ) THEN
    RAISE EXCEPTION 'Only ACTIVE OWNER and ADMIN members can edit stock submissions.'
      USING ERRCODE = '42501';
  END IF;

  IF v_submission.updated_at <> p_expected_updated_at THEN
    RAISE EXCEPTION 'Submission changed since it was read; reload before editing.'
      USING ERRCODE = '40001';
  END IF;

  IF v_submission.status NOT IN ('PENDING_APPROVAL', 'APPROVED') THEN
    RAISE EXCEPTION 'Only pending or same-day verified submissions can be edited by the owner.'
      USING ERRCODE = '55000';
  END IF;

  v_now := pg_catalog.clock_timestamp();
  v_today_ist := (v_now AT TIME ZONE 'Asia/Kolkata')::DATE;
  v_was_approved := (v_submission.status = 'APPROVED');

  IF v_was_approved THEN
    IF v_submission.approved_transaction_id IS NULL THEN
      RAISE EXCEPTION 'Verified submission is missing its posted transaction.' USING ERRCODE = '55000';
    END IF;

    SELECT st.*
    INTO v_old_tx
    FROM public.stock_transactions st
    WHERE st.id = v_submission.approved_transaction_id
      AND st.business_id = v_submission.business_id
    FOR UPDATE;

    IF NOT FOUND OR v_old_tx.status <> 'POSTED' THEN
      RAISE EXCEPTION 'Verified submission transaction can no longer be edited.'
        USING ERRCODE = '55000';
    END IF;

    v_verified_ts := COALESCE(v_submission.verified_at, v_old_tx.created_at, v_submission.updated_at);
    v_verified_ist_date := (v_verified_ts AT TIME ZONE 'Asia/Kolkata')::DATE;

    IF v_today_ist > v_verified_ist_date THEN
      RAISE EXCEPTION 'Verified submissions can only be edited before 12:00 AM IST of the next day.'
        USING ERRCODE = '55000';
    END IF;
  END IF;

  SELECT w.status
  INTO v_warehouse_status
  FROM public.warehouses w
  WHERE w.id = p_warehouse_id
    AND w.business_id = v_submission.business_id
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target warehouse not found in your business.' USING ERRCODE = 'P0002';
  END IF;
  IF pg_catalog.upper(COALESCE(v_warehouse_status, '')) <> 'ACTIVE' THEN
    RAISE EXCEPTION 'Stock submissions require an ACTIVE warehouse.' USING ERRCODE = '22023';
  END IF;

  v_reference_number := NULLIF(pg_catalog.btrim(p_reference_number), '');
  v_notes := NULLIF(pg_catalog.btrim(p_notes), '');
  v_vehicle_number := NULLIF(pg_catalog.btrim(p_vehicle_number), '');
  v_sender_name := CASE WHEN v_new_tx_type = 'INWARD' THEN NULLIF(pg_catalog.btrim(p_sender_name), '') ELSE NULL END;
  v_sender_city := CASE WHEN v_new_tx_type = 'INWARD' THEN NULLIF(pg_catalog.btrim(p_sender_city), '') ELSE NULL END;
  v_receiver_name := CASE WHEN v_new_tx_type = 'OUTWARD' THEN NULLIF(pg_catalog.btrim(p_receiver_name), '') ELSE NULL END;
  v_receiver_city := CASE WHEN v_new_tx_type = 'OUTWARD' THEN NULLIF(pg_catalog.btrim(p_receiver_city), '') ELSE NULL END;

  IF p_items IS NULL OR pg_catalog.jsonb_typeof(p_items) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'p_items must be a JSON array.' USING ERRCODE = '22023';
  END IF;
  IF pg_catalog.jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'At least one submission line item is required.' USING ERRCODE = '22023';
  END IF;
  IF pg_catalog.jsonb_array_length(p_items) > 200 THEN
    RAISE EXCEPTION 'A submission cannot contain more than 200 line items.' USING ERRCODE = '22023';
  END IF;

  DROP TABLE IF EXISTS pg_temp.tmp_owner_edit_stock_lines;
  CREATE TEMP TABLE tmp_owner_edit_stock_lines (
    line_order INTEGER NOT NULL,
    commodity_id UUID NOT NULL,
    entered_quantity NUMERIC(12, 3) NOT NULL,
    entered_unit TEXT NOT NULL,
    bag_weight_kg NUMERIC(8, 3),
    actual_weight NUMERIC(12, 3),
    actual_weight_unit TEXT,
    price_per_unit NUMERIC(18, 4),
    price_unit TEXT,
    source_unregistered_submission_id UUID
  ) ON COMMIT DROP;

  FOR v_item IN
    SELECT elem.value AS item, elem.ordinality::INTEGER AS line_order
    FROM pg_catalog.jsonb_array_elements(p_items) WITH ORDINALITY AS elem(value, ordinality)
  LOOP
    IF pg_catalog.jsonb_typeof(v_item.item) <> 'object' THEN
      RAISE EXCEPTION 'Each line item must be a JSON object.' USING ERRCODE = '22023';
    END IF;

    v_commodity_id_text := NULLIF(pg_catalog.btrim(v_item.item->>'commodity_id'), '');
    IF v_commodity_id_text IS NULL
       OR v_commodity_id_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
      RAISE EXCEPTION 'Invalid commodity_id at line %.', v_item.line_order USING ERRCODE = '22023';
    END IF;
    v_commodity_id := v_commodity_id_text::UUID;

    IF v_item.item->'entered_quantity' IS NULL
       OR pg_catalog.jsonb_typeof(v_item.item->'entered_quantity') NOT IN ('number', 'string') THEN
      RAISE EXCEPTION 'entered_quantity is required at line %.', v_item.line_order USING ERRCODE = '22023';
    END IF;
    v_quantity_text := pg_catalog.btrim(v_item.item->>'entered_quantity');
    IF v_quantity_text !~ '^[0-9]+(\.[0-9]{1,3})?$' THEN
      RAISE EXCEPTION 'entered_quantity must be a positive decimal with at most 3 decimal places at line %.', v_item.line_order USING ERRCODE = '22023';
    END IF;
    v_quantity_num := v_quantity_text::NUMERIC;
    IF v_quantity_num <= 0 OR v_quantity_num > 1000000.000 THEN
      RAISE EXCEPTION 'entered_quantity must be > 0 and <= 1,000,000 at line %.', v_item.line_order USING ERRCODE = '22023';
    END IF;
    v_quantity := v_quantity_num::NUMERIC(12, 3);

    v_unit := pg_catalog.upper(pg_catalog.btrim(COALESCE(v_item.item->>'entered_unit', '')));
    IF v_unit NOT IN ('KG', 'QUINTAL', 'METRIC_TONNE', 'BAG') THEN
      RAISE EXCEPTION 'Invalid entered_unit at line %.', v_item.line_order USING ERRCODE = '22023';
    END IF;

    IF v_unit = 'BAG' THEN
      IF v_item.item->'bag_weight_kg' IS NULL
         OR pg_catalog.jsonb_typeof(v_item.item->'bag_weight_kg') NOT IN ('number', 'string') THEN
        RAISE EXCEPTION 'bag_weight_kg is required for BAG at line %.', v_item.line_order USING ERRCODE = '22023';
      END IF;
      v_bag_weight_text := pg_catalog.btrim(v_item.item->>'bag_weight_kg');
      IF v_bag_weight_text !~ '^[0-9]+(\.[0-9]{1,3})?$' THEN
        RAISE EXCEPTION 'bag_weight_kg must be a positive decimal with at most 3 decimal places at line %.', v_item.line_order USING ERRCODE = '22023';
      END IF;
      v_bag_weight_num := v_bag_weight_text::NUMERIC;
      IF v_bag_weight_num <= 0 OR v_bag_weight_num > 10000.000 THEN
        RAISE EXCEPTION 'bag_weight_kg must be > 0 and <= 10,000 at line %.', v_item.line_order USING ERRCODE = '22023';
      END IF;
      v_bag_weight := v_bag_weight_num::NUMERIC(8, 3);
    ELSE
      IF v_item.item ? 'bag_weight_kg'
         AND pg_catalog.jsonb_typeof(v_item.item->'bag_weight_kg') <> 'null' THEN
        RAISE EXCEPTION 'bag_weight_kg must be NULL for non-BAG units at line %.', v_item.line_order USING ERRCODE = '22023';
      END IF;
      v_bag_weight := NULL;
    END IF;

    v_actual_weight_text := NULLIF(pg_catalog.btrim(v_item.item->>'actual_weight'), '');
    v_actual_weight_unit := NULLIF(pg_catalog.upper(pg_catalog.btrim(v_item.item->>'actual_weight_unit')), '');
    IF (v_actual_weight_text IS NULL) <> (v_actual_weight_unit IS NULL) THEN
      RAISE EXCEPTION 'actual_weight and actual_weight_unit must both be provided or both be NULL at line %.', v_item.line_order
        USING ERRCODE = '22023';
    END IF;
    IF v_actual_weight_text IS NULL THEN
      v_actual_weight := NULL;
      v_actual_weight_unit := NULL;
    ELSE
      IF pg_catalog.jsonb_typeof(v_item.item->'actual_weight') NOT IN ('number', 'string')
         OR v_actual_weight_text !~ '^[0-9]+(\.[0-9]{1,3})?$' THEN
        RAISE EXCEPTION 'actual_weight must be a positive decimal with at most 3 decimal places at line %.', v_item.line_order
          USING ERRCODE = '22023';
      END IF;
      v_actual_weight_num := v_actual_weight_text::NUMERIC;
      IF v_actual_weight_num <= 0 OR v_actual_weight_num > 1000000.000 THEN
        RAISE EXCEPTION 'actual_weight must be > 0 and <= 1,000,000 at line %.', v_item.line_order
          USING ERRCODE = '22023';
      END IF;
      v_actual_weight := v_actual_weight_num::NUMERIC(12, 3);
    END IF;

    PERFORM public.compute_stock_weights(
      v_quantity, v_unit, v_bag_weight, v_actual_weight, v_actual_weight_unit
    );

    v_price_text := NULLIF(pg_catalog.btrim(v_item.item->>'price_per_unit'), '');
    v_price_unit := NULLIF(pg_catalog.upper(pg_catalog.btrim(v_item.item->>'price_unit')), '');
    IF (v_price_text IS NULL) <> (v_price_unit IS NULL) THEN
      RAISE EXCEPTION 'price_per_unit and price_unit must both be provided or both be NULL at line %.', v_item.line_order
        USING ERRCODE = '22023';
    END IF;
    IF v_price_text IS NULL THEN
      v_price_per_unit := NULL;
      v_price_unit := NULL;
    ELSE
      IF pg_catalog.jsonb_typeof(v_item.item->'price_per_unit') NOT IN ('number', 'string')
         OR v_price_text !~ '^[0-9]+(\.[0-9]{1,4})?$' THEN
        RAISE EXCEPTION 'price_per_unit must be a positive decimal with at most 4 decimal places at line %.', v_item.line_order
          USING ERRCODE = '22023';
      END IF;
      IF v_price_unit NOT IN ('KG', 'QUINTAL', 'METRIC_TONNE', 'BAG') THEN
        RAISE EXCEPTION 'Invalid price_unit at line %.', v_item.line_order USING ERRCODE = '22023';
      END IF;
      v_price_num := v_price_text::NUMERIC;
      IF v_price_num <= 0 OR v_price_num > 99999999999999.9999 THEN
        RAISE EXCEPTION 'price_per_unit must fit NUMERIC(18,4) and be > 0 at line %.', v_item.line_order
          USING ERRCODE = '22023';
      END IF;
      v_price_per_unit := v_price_num::NUMERIC(18, 4);
    END IF;

    v_source_id_text := NULLIF(pg_catalog.btrim(v_item.item->>'source_unregistered_submission_id'), '');
    v_source_id := NULL;
    IF v_source_id_text IS NOT NULL THEN
      IF v_source_id_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
        RAISE EXCEPTION 'Invalid source_unregistered_submission_id at line %.', v_item.line_order USING ERRCODE = '22023';
      END IF;
      SELECT pg_catalog.upper(uc.status::TEXT), uc.resolved_commodity_id
      INTO v_source_status, v_source_commodity_id
      FROM public.unregistered_commodities uc
      WHERE uc.id = v_source_id_text::UUID
        AND uc.business_id = v_submission.business_id
        AND uc.warehouse_id = p_warehouse_id
      FOR SHARE;
      IF FOUND AND v_source_status = 'MAPPED' AND v_source_commodity_id = v_commodity_id THEN
        v_source_id := v_source_id_text::UUID;
      END IF;
    END IF;

    INSERT INTO pg_temp.tmp_owner_edit_stock_lines (
      line_order, commodity_id, entered_quantity, entered_unit, bag_weight_kg,
      actual_weight, actual_weight_unit, price_per_unit, price_unit, source_unregistered_submission_id
    )
    VALUES (
      v_item.line_order, v_commodity_id, v_quantity, v_unit, v_bag_weight,
      v_actual_weight, v_actual_weight_unit, v_price_per_unit, v_price_unit, v_source_id
    );
  END LOOP;

  -- Verify every referenced commodity is active and assigned to target warehouse
  FOR v_item IN
    SELECT DISTINCT l.commodity_id
    FROM pg_temp.tmp_owner_edit_stock_lines l
    ORDER BY l.commodity_id
  LOOP
    SELECT bc.is_active
    INTO v_commodity_active
    FROM public.business_commodities bc
    WHERE bc.id = v_item.commodity_id
      AND bc.business_id = v_submission.business_id
    FOR SHARE;
    IF NOT FOUND OR NOT COALESCE(v_commodity_active, FALSE) THEN
      RAISE EXCEPTION 'Commodity % is missing or inactive.', v_item.commodity_id USING ERRCODE = '22023';
    END IF;

    PERFORM 1
    FROM public.warehouse_commodities wc
    WHERE wc.business_id = v_submission.business_id
      AND wc.warehouse_id = p_warehouse_id
      AND wc.commodity_id = v_item.commodity_id
    FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Commodity % is not assigned to the selected warehouse.', v_item.commodity_id USING ERRCODE = '22023';
    END IF;
  END LOOP;

  v_before_snapshot := pg_catalog.jsonb_build_object(
    'submission', pg_catalog.to_jsonb(v_submission),
    'items', COALESCE(
      (
        SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(i) ORDER BY i.line_order)
        FROM public.stock_transaction_submission_items i
        WHERE i.business_id = v_submission.business_id
          AND i.submission_id = v_submission.id
      ),
      '[]'::JSONB
    )
  );

  SELECT pg_catalog.jsonb_agg(
    pg_catalog.jsonb_build_object(
      'commodity_id', l.commodity_id,
      'entered_quantity', l.entered_quantity,
      'entered_unit', l.entered_unit,
      'bag_weight_kg', l.bag_weight_kg,
      'source_unregistered_submission_id', l.source_unregistered_submission_id
    ) || pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object(
      'price_per_unit', l.price_per_unit,
      'price_unit', l.price_unit,
      'actual_weight', l.actual_weight,
      'actual_weight_unit', l.actual_weight_unit
    )) ORDER BY l.line_order
  )
  INTO v_items_json
  FROM pg_temp.tmp_owner_edit_stock_lines l;

  v_post_payload := pg_catalog.jsonb_build_object(
    'business_id', v_submission.business_id,
    'warehouse_id', p_warehouse_id,
    'transaction_type', v_new_tx_type,
    'transaction_date', v_submission.transaction_date,
    'reference_number', v_reference_number,
    'notes', v_notes,
    'items', v_items_json
  ) || pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object(
    'vehicle_number', v_vehicle_number,
    'sender_name', v_sender_name,
    'sender_city', v_sender_city,
    'receiver_name', v_receiver_name,
    'receiver_city', v_receiver_city
  ));
  v_post_payload_hash := pg_catalog.encode(
    pg_catalog.sha256(pg_catalog.convert_to(v_post_payload::TEXT, 'UTF8')),
    'hex'
  );

  v_rev_token := pg_catalog.replace(pg_catalog.gen_random_uuid()::TEXT, '-', '');

  -- Remove existing submission items before possible warehouse_id change
  DELETE FROM public.stock_transaction_submission_items i
  WHERE i.business_id = v_submission.business_id
    AND i.submission_id = v_submission.id;

  -- When replacing an already-APPROVED INWARD with another INWARD in the same warehouse,
  -- post the new INWARD first so balances never temporarily dip below zero if subsequent
  -- outward movements consumed part of the original inward.
  v_reverse_first := TRUE;
  IF v_was_approved AND v_old_tx.transaction_type = 'INWARD' AND v_new_tx_type = 'INWARD' AND v_old_tx.warehouse_id = p_warehouse_id THEN
    v_reverse_first := FALSE;
  END IF;

  IF v_was_approved AND v_reverse_first THEN
    v_rev_tx_id := public._internal_reverse_transaction_for_owner_edit(
      v_old_tx.id, v_submission.business_id, v_actor_id, v_rev_token, v_today_ist, v_remark
    );
  END IF;

  v_post_result := public.post_stock_transaction(
    v_submission.business_id,
    p_warehouse_id,
    v_new_tx_type,
    v_submission.transaction_date,
    v_reference_number,
    v_notes,
    'submission-owner-edit:' || v_submission.id::TEXT || ':' || v_rev_token,
    v_post_payload_hash,
    v_items_json,
    v_vehicle_number,
    v_sender_name,
    v_sender_city,
    v_receiver_name,
    v_receiver_city
  );

  v_new_tx := v_post_result->'transaction';
  IF v_new_tx IS NULL OR v_new_tx->>'id' IS NULL THEN
    RAISE EXCEPTION 'Posting RPC returned no transaction.' USING ERRCODE = '22023';
  END IF;
  v_new_tx_id := (v_new_tx->>'id')::UUID;

  IF v_was_approved AND NOT v_reverse_first THEN
    v_rev_tx_id := public._internal_reverse_transaction_for_owner_edit(
      v_old_tx.id, v_submission.business_id, v_actor_id, v_rev_token, v_today_ist, v_remark
    );
  END IF;

  UPDATE public.stock_transaction_submissions s
  SET
    warehouse_id = p_warehouse_id,
    transaction_type = v_new_tx_type,
    status = 'APPROVED',
    approved_transaction_id = v_new_tx_id,
    reference_number = v_reference_number,
    notes = v_notes,
    vehicle_number = v_vehicle_number,
    sender_name = v_sender_name,
    sender_city = v_sender_city,
    receiver_name = v_receiver_name,
    receiver_city = v_receiver_city,
    request_payload_hash = v_post_payload_hash,
    rejection_reason = NULL,
    edited_by_owner = TRUE,
    last_edited_by = v_actor_id,
    last_edited_at = v_now,
    verified_at = COALESCE(s.verified_at, v_now),
    owner_remark = COALESCE(v_remark, s.owner_remark),
    updated_at = GREATEST(v_now, s.updated_at + INTERVAL '1 microsecond')
  WHERE s.business_id = v_submission.business_id
    AND s.id = v_submission.id
  RETURNING s.* INTO v_submission;

  INSERT INTO public.stock_transaction_submission_items (
    business_id, submission_id, warehouse_id, commodity_id, line_order,
    entered_quantity, entered_unit, bag_weight_kg,
    actual_weight, actual_weight_unit,
    price_per_unit, price_unit,
    source_unregistered_submission_id
  )
  SELECT
    v_submission.business_id, v_submission.id, p_warehouse_id, l.commodity_id, l.line_order,
    l.entered_quantity, l.entered_unit, l.bag_weight_kg,
    l.actual_weight, l.actual_weight_unit,
    l.price_per_unit, l.price_unit,
    l.source_unregistered_submission_id
  FROM pg_temp.tmp_owner_edit_stock_lines l
  ORDER BY l.line_order;

  v_after_snapshot := pg_catalog.jsonb_build_object(
    'submission', pg_catalog.to_jsonb(v_submission),
    'items', COALESCE(
      (
        SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(i) ORDER BY i.line_order)
        FROM public.stock_transaction_submission_items i
        WHERE i.business_id = v_submission.business_id
          AND i.submission_id = v_submission.id
      ),
      '[]'::JSONB
    )
  );

  INSERT INTO public.stock_transaction_reviews (
    business_id, submission_id, warehouse_id, event_type, actor_user_id, reason,
    before_snapshot, after_snapshot
  )
  VALUES (
    v_submission.business_id, v_submission.id, p_warehouse_id, 'OWNER_EDITED', v_actor_id, v_remark,
    v_before_snapshot, v_after_snapshot
  );

  IF v_was_approved AND v_rev_tx_id IS NOT NULL THEN
    INSERT INTO public.stock_submission_edit_revisions (
      business_id, submission_id, superseded_transaction_id, reversal_transaction_id, actor_user_id
    )
    VALUES (
      v_submission.business_id, v_submission.id, v_old_tx.id, v_rev_tx_id, v_actor_id
    );
  END IF;

  RETURN pg_catalog.jsonb_build_object(
    'submission', pg_catalog.to_jsonb(v_submission),
    'transaction', v_new_tx,
    'items', v_after_snapshot->'items'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.owner_edit_stock_transaction_submission(
  UUID, TIMESTAMPTZ, UUID, TEXT, JSONB, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT
) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.owner_edit_stock_transaction_submission(
  UUID, TIMESTAMPTZ, UUID, TEXT, JSONB, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT
) TO authenticated;

-- ---------------------------------------------------------------------------
-- 7. Update restore_stock_transaction_submission to clear verified_at cleanly
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.restore_stock_transaction_submission(
  p_submission_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor_id UUID;
  v_submission public.stock_transaction_submissions;
  v_items_json JSONB;
  v_before_snapshot JSONB;
  v_after_snapshot JSONB;
BEGIN
  v_actor_id := auth.uid();
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;
  IF p_submission_id IS NULL THEN
    RAISE EXCEPTION 'submission_id is required.' USING ERRCODE = '22023';
  END IF;

  SELECT s.*
  INTO v_submission
  FROM public.stock_transaction_submissions s
  WHERE s.id = p_submission_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Submission not found.' USING ERRCODE = 'P0002';
  END IF;
  IF NOT COALESCE(
    public.has_business_role(v_submission.business_id, ARRAY['OWNER', 'ADMIN']),
    FALSE
  ) THEN
    RAISE EXCEPTION 'Only active OWNER and ADMIN members can restore submissions.'
      USING ERRCODE = '42501';
  END IF;
  IF v_submission.status <> 'REJECTED' THEN
    RAISE EXCEPTION 'Only REJECTED submissions can be restored.' USING ERRCODE = '55000';
  END IF;

  SELECT COALESCE(
    pg_catalog.jsonb_agg(pg_catalog.to_jsonb(i) ORDER BY i.line_order),
    '[]'::JSONB
  )
  INTO v_items_json
  FROM public.stock_transaction_submission_items i
  WHERE i.business_id = v_submission.business_id
    AND i.submission_id = v_submission.id;

  v_before_snapshot := pg_catalog.jsonb_build_object(
    'submission', pg_catalog.to_jsonb(v_submission),
    'items', v_items_json
  );

  UPDATE public.stock_transaction_submissions s
  SET
    status = 'PENDING_APPROVAL',
    rejection_reason = NULL,
    verified_at = NULL,
    updated_at = GREATEST(pg_catalog.clock_timestamp(), s.updated_at + INTERVAL '1 microsecond')
  WHERE s.business_id = v_submission.business_id
    AND s.id = v_submission.id
  RETURNING s.* INTO v_submission;

  v_after_snapshot := pg_catalog.jsonb_build_object(
    'submission', pg_catalog.to_jsonb(v_submission),
    'items', v_items_json
  );

  INSERT INTO public.stock_transaction_reviews (
    business_id, submission_id, warehouse_id, event_type, actor_user_id,
    before_snapshot, after_snapshot
  )
  VALUES (
    v_submission.business_id, v_submission.id, v_submission.warehouse_id, 'RESTORED', v_actor_id,
    v_before_snapshot, v_after_snapshot
  );

  RETURN pg_catalog.jsonb_build_object(
    'submission', pg_catalog.to_jsonb(v_submission),
    'items', v_items_json
  );
END;
$$;

-- ---------------------------------------------------------------------------
-- 8. Filter Superseded Edit-Revision Pairs from get_warehouse_stock_history
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_warehouse_stock_history(
  p_business_id UUID,
  p_warehouse_id UUID,
  p_commodity_id UUID DEFAULT NULL,
  p_employee_id UUID DEFAULT NULL,
  p_from_date DATE DEFAULT NULL,
  p_to_date DATE DEFAULT NULL,
  p_supplier TEXT DEFAULT NULL,
  p_customer TEXT DEFAULT NULL,
  p_direction TEXT DEFAULT NULL,
  p_limit INTEGER DEFAULT 10,
  p_offset INTEGER DEFAULT 0,
  p_created_before TIMESTAMPTZ DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_supplier TEXT := NULLIF(pg_catalog.btrim(p_supplier), '');
  v_customer TEXT := NULLIF(pg_catalog.btrim(p_customer), '');
  v_direction TEXT := pg_catalog.upper(NULLIF(pg_catalog.btrim(p_direction), ''));
  v_total BIGINT;
  v_transactions JSONB;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  IF p_business_id IS NULL OR p_warehouse_id IS NULL THEN
    RAISE EXCEPTION 'business_id and warehouse_id are required.' USING ERRCODE = '22023';
  END IF;

  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 100
     OR p_offset IS NULL OR p_offset < 0 OR p_offset > 1000000000 THEN
    RAISE EXCEPTION 'Invalid history pagination.' USING ERRCODE = '22023';
  END IF;

  IF p_from_date IS NOT NULL AND p_to_date IS NOT NULL AND p_from_date > p_to_date THEN
    RAISE EXCEPTION 'End date must be on or after start date.' USING ERRCODE = '22023';
  END IF;

  IF v_supplier IS NOT NULL AND pg_catalog.char_length(v_supplier) > 100 THEN
    RAISE EXCEPTION 'Supplier filter must not exceed 100 characters.' USING ERRCODE = '22023';
  END IF;
  IF v_customer IS NOT NULL AND pg_catalog.char_length(v_customer) > 100 THEN
    RAISE EXCEPTION 'Customer filter must not exceed 100 characters.' USING ERRCODE = '22023';
  END IF;
  IF v_direction IS NOT NULL AND v_direction NOT IN ('INWARD', 'OUTWARD') THEN
    RAISE EXCEPTION 'Invalid transaction direction.' USING ERRCODE = '22023';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.business_memberships bm
    WHERE bm.business_id = p_business_id
      AND bm.user_id = auth.uid()
      AND bm.status = 'ACTIVE'
      AND pg_catalog.upper(bm.role::TEXT) IN ('OWNER', 'ADMIN')
  ) THEN
    RAISE EXCEPTION 'Owner or administrator access is required.' USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.warehouses w
    WHERE w.id = p_warehouse_id
      AND w.business_id = p_business_id
  ) THEN
    RAISE EXCEPTION 'Warehouse not found in the active business.' USING ERRCODE = 'P0002';
  END IF;

  WITH attributed AS (
    SELECT
      tx.id,
      tx.business_id,
      tx.warehouse_id,
      tx.document_number,
      tx.transaction_type,
      tx.status,
      tx.transaction_date,
      tx.reference_number,
      tx.vehicle_number,
      tx.created_at,
      COALESCE(sub.submitted_by, tx.created_by) AS actor_user_id,
      CASE WHEN sub.submitted_by IS NOT NULL THEN 'EMPLOYEE' ELSE 'OWNER_ADMIN' END AS actor_role,
      CASE
        WHEN tx.transaction_type = 'INWARD' THEN tx.sender_name
        WHEN tx.transaction_type = 'REVERSAL' AND original.transaction_type = 'INWARD'
          THEN COALESCE(tx.receiver_name, original.sender_name, tx.sender_name)
        ELSE NULL
      END AS supplier_name,
      CASE
        WHEN tx.transaction_type = 'OUTWARD' THEN tx.receiver_name
        WHEN tx.transaction_type = 'REVERSAL' AND original.transaction_type = 'OUTWARD'
          THEN COALESCE(tx.sender_name, original.receiver_name, tx.receiver_name)
        ELSE NULL
      END AS customer_name,
      original.document_number AS reversal_of_document_number
    FROM public.stock_transactions tx
    LEFT JOIN public.stock_transaction_submissions sub
      ON sub.business_id = tx.business_id
      AND sub.approved_transaction_id = tx.id
      AND sub.status = 'APPROVED'
    LEFT JOIN public.stock_transactions original
      ON original.business_id = tx.business_id
      AND original.id = tx.reverses_transaction_id
    WHERE tx.business_id = p_business_id
      AND tx.warehouse_id = p_warehouse_id
      AND tx.status IN ('POSTED', 'REVERSED')
      AND NOT EXISTS (
        SELECT 1
        FROM public.stock_submission_edit_revisions r
        WHERE r.business_id = tx.business_id
          AND (r.superseded_transaction_id = tx.id OR r.reversal_transaction_id = tx.id)
      )
      AND (p_created_before IS NULL OR tx.created_at <= p_created_before)
      AND (p_from_date IS NULL OR tx.transaction_date >= p_from_date)
      AND (p_to_date IS NULL OR tx.transaction_date <= p_to_date)
      AND (p_employee_id IS NULL OR COALESCE(sub.submitted_by, tx.created_by) = p_employee_id)
      AND (
        v_supplier IS NULL
        OR pg_catalog.strpos(
          pg_catalog.lower(COALESCE(
            CASE
              WHEN tx.transaction_type = 'INWARD' THEN tx.sender_name
              WHEN tx.transaction_type = 'REVERSAL' AND original.transaction_type = 'INWARD'
                THEN COALESCE(tx.receiver_name, original.sender_name, tx.sender_name)
              ELSE NULL
            END,
            ''
          )),
          pg_catalog.lower(v_supplier)
        ) > 0
      )
      AND (
        v_customer IS NULL
        OR pg_catalog.strpos(
          pg_catalog.lower(COALESCE(
            CASE
              WHEN tx.transaction_type = 'OUTWARD' THEN tx.receiver_name
              WHEN tx.transaction_type = 'REVERSAL' AND original.transaction_type = 'OUTWARD'
                THEN COALESCE(tx.sender_name, original.receiver_name, tx.receiver_name)
              ELSE NULL
            END,
            ''
          )),
          pg_catalog.lower(v_customer)
        ) > 0
      )
      AND (
        (p_commodity_id IS NULL AND v_direction IS NULL)
        OR EXISTS (
          SELECT 1
          FROM public.stock_ledger_entries e
          WHERE e.business_id = tx.business_id
            AND e.transaction_id = tx.id
            AND (p_commodity_id IS NULL OR e.commodity_id = p_commodity_id)
            AND (
              v_direction IS NULL
              OR (
                v_direction = 'INWARD'
                AND (
                  e.entry_type = 'OPENING'
                  OR (
                    e.entry_type <> 'OPENING'
                    AND e.direction = 1
                  )
                )
              )
              OR (
                e.entry_type <> 'OPENING'
                AND e.direction = CASE WHEN v_direction = 'INWARD' THEN 1 ELSE -1 END
              )
            )
        )
      )
  ),
  counted AS (
    SELECT pg_catalog.count(*) AS total
    FROM attributed
  ),
  page_rows AS (
    SELECT *
    FROM attributed
    ORDER BY transaction_date DESC, created_at DESC, id DESC
    LIMIT p_limit
    OFFSET p_offset
  )
  SELECT
    counted.total,
    COALESCE(
      pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'id', page_rows.id,
          'documentNumber', page_rows.document_number,
          'transactionType', page_rows.transaction_type,
          'status', page_rows.status,
          'transactionDate', page_rows.transaction_date,
          'referenceNumber', page_rows.reference_number,
          'vehicleNumber', page_rows.vehicle_number,
          'supplierName', page_rows.supplier_name,
          'customerName', page_rows.customer_name,
          'createdAt', page_rows.created_at,
          'actorUserId', page_rows.actor_user_id,
          'actorRole', page_rows.actor_role,
          'reversalOfDocumentNumber', page_rows.reversal_of_document_number,
          'entries', (
            SELECT COALESCE(
              pg_catalog.jsonb_agg(
                pg_catalog.jsonb_build_object(
                  'id', entry.id,
                  'commodityId', entry.commodity_id,
                  'commodityName', commodity.name,
                  'entryType', entry.entry_type,
                  'direction', entry.direction,
                  'enteredQuantity', entry.entered_quantity,
                  'enteredUnit', entry.entered_unit,
                  'bagWeightKg', entry.bag_weight_kg,
                  'estimatedWeightKg', entry.estimated_weight_kg,
                  'actualWeight', entry.actual_weight,
                  'actualWeightUnit', entry.actual_weight_unit,
                  'actualWeightKg', entry.actual_weight_kg,
                  'effectiveWeightKg', entry.effective_weight_kg,
                  'quantityKg', entry.quantity_kg
                )
                ORDER BY entry.created_at ASC, entry.id ASC
              ),
              '[]'::JSONB
            )
            FROM public.stock_ledger_entries entry
            JOIN public.business_commodities commodity
              ON commodity.business_id = entry.business_id
              AND commodity.id = entry.commodity_id
            WHERE entry.business_id = page_rows.business_id
              AND entry.warehouse_id = page_rows.warehouse_id
              AND entry.transaction_id = page_rows.id
          )
        )
        ORDER BY page_rows.transaction_date DESC, page_rows.created_at DESC, page_rows.id DESC
      ) FILTER (WHERE page_rows.id IS NOT NULL),
      '[]'::JSONB
    )
  INTO v_total, v_transactions
  FROM counted
  LEFT JOIN page_rows ON TRUE
  GROUP BY counted.total;

  RETURN pg_catalog.jsonb_build_object(
    'total', v_total,
    'transactions', COALESCE(v_transactions, '[]'::JSONB)
  );
END;
$$;
