-- ============================================================================
-- DhaanyaOS Stock Ledger - Migration 2B.2: Review and Approval RPCs
-- ============================================================================
-- Adds owner/admin approval, rejection, and restoration RPCs. Approval delegates
-- all ledger writes and balance locking to public.post_stock_transaction.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.approve_stock_transaction_submission(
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
  v_submitter_role TEXT;
  v_warehouse_status TEXT;
  v_item_count BIGINT;
  v_item RECORD;
  v_commodity_active BOOLEAN;
  v_source_row public.unregistered_commodities;
  v_items_json JSONB;
  v_before_snapshot JSONB;
  v_after_snapshot JSONB;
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
    RAISE EXCEPTION 'Only active OWNER and ADMIN members can approve submissions.'
      USING ERRCODE = '42501';
  END IF;

  IF v_submission.status = 'APPROVED' THEN
    SELECT pg_catalog.to_jsonb(st)
    INTO v_transaction
    FROM public.stock_transactions st
    WHERE st.business_id = v_submission.business_id
      AND st.id = v_submission.approved_transaction_id
      AND st.warehouse_id = v_submission.warehouse_id
      AND st.transaction_type = v_submission.transaction_type
    FOR SHARE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Approved submission has no matching posted transaction.'
        USING ERRCODE = '23503';
    END IF;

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

  SELECT pg_catalog.jsonb_agg(
    pg_catalog.jsonb_build_object(
      'commodity_id', i.commodity_id,
      'entered_quantity', i.entered_quantity,
      'entered_unit', i.entered_unit,
      'bag_weight_kg', i.bag_weight_kg,
      'source_unregistered_submission_id', i.source_unregistered_submission_id
    ) ORDER BY i.line_order
  )
  INTO v_items_json
  FROM public.stock_transaction_submission_items i
  WHERE i.business_id = v_submission.business_id
    AND i.submission_id = v_submission.id
    AND i.warehouse_id = v_submission.warehouse_id;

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

  v_post_result := public.post_stock_transaction(
    v_submission.business_id,
    v_submission.warehouse_id,
    v_submission.transaction_type,
    v_submission.transaction_date,
    v_submission.reference_number,
    v_submission.notes,
    'submission-approval:' || v_submission.id::TEXT,
    v_submission.request_payload_hash,
    v_items_json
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

  UPDATE public.stock_transaction_submissions s
  SET
    status = 'APPROVED',
    approved_transaction_id = v_transaction_id,
    updated_at = GREATEST(pg_catalog.clock_timestamp(), s.updated_at + INTERVAL '1 microsecond'),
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
    business_id, submission_id, warehouse_id, event_type, actor_user_id,
    before_snapshot, after_snapshot
  )
  VALUES (
    v_submission.business_id, v_submission.id, v_submission.warehouse_id, 'APPROVED', v_actor_id,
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

CREATE OR REPLACE FUNCTION public.reject_stock_transaction_submission(
  p_submission_id UUID,
  p_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor_id UUID;
  v_submission public.stock_transaction_submissions;
  v_reason TEXT;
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
    RAISE EXCEPTION 'Only active OWNER and ADMIN members can reject submissions.'
      USING ERRCODE = '42501';
  END IF;
  IF v_submission.status <> 'PENDING_APPROVAL' THEN
    RAISE EXCEPTION 'Only PENDING_APPROVAL submissions can be rejected.' USING ERRCODE = '55000';
  END IF;

  v_reason := NULLIF(pg_catalog.btrim(p_reason), '');
  IF v_reason IS NULL THEN
    RAISE EXCEPTION 'A nonblank rejection reason is required.' USING ERRCODE = '22023';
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
    status = 'REJECTED',
    rejection_reason = v_reason,
    updated_at = GREATEST(pg_catalog.clock_timestamp(), s.updated_at + INTERVAL '1 microsecond')
  WHERE s.business_id = v_submission.business_id
    AND s.id = v_submission.id
  RETURNING s.* INTO v_submission;

  v_after_snapshot := pg_catalog.jsonb_build_object(
    'submission', pg_catalog.to_jsonb(v_submission),
    'items', v_items_json
  );

  INSERT INTO public.stock_transaction_reviews (
    business_id, submission_id, warehouse_id, event_type, actor_user_id, reason,
    before_snapshot, after_snapshot
  )
  VALUES (
    v_submission.business_id, v_submission.id, v_submission.warehouse_id, 'REJECTED', v_actor_id, v_reason,
    v_before_snapshot, v_after_snapshot
  );

  RETURN pg_catalog.jsonb_build_object(
    'submission', pg_catalog.to_jsonb(v_submission),
    'items', v_items_json
  );
END;
$$;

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

REVOKE ALL ON FUNCTION public.approve_stock_transaction_submission(UUID)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.approve_stock_transaction_submission(UUID)
  TO authenticated;

REVOKE ALL ON FUNCTION public.reject_stock_transaction_submission(UUID, TEXT)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.reject_stock_transaction_submission(UUID, TEXT)
  TO authenticated;

REVOKE ALL ON FUNCTION public.restore_stock_transaction_submission(UUID)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.restore_stock_transaction_submission(UUID)
  TO authenticated;

DO $$
DECLARE
  v_approval_owner OID;
  v_post_function OID;
BEGIN
  SELECT p.proowner
  INTO v_approval_owner
  FROM pg_catalog.pg_proc p
  WHERE p.oid = pg_catalog.to_regprocedure(
    'public.approve_stock_transaction_submission(uuid)'
  )::OID;

  v_post_function := pg_catalog.to_regprocedure(
    'public.post_stock_transaction(uuid,uuid,text,date,text,text,text,text,jsonb)'
  )::OID;

  IF v_approval_owner IS NULL
     OR v_post_function IS NULL
     OR NOT pg_catalog.has_function_privilege(v_approval_owner, v_post_function, 'EXECUTE') THEN
    RAISE EXCEPTION 'The approval function owner must be able to execute public.post_stock_transaction.'
      USING ERRCODE = '42501';
  END IF;
END;
$$;
