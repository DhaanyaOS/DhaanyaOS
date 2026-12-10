-- ============================================================================
-- DhaanyaOS Stock Ledger - Migration 2B.1: Employee Submission RPCs
-- ============================================================================
-- Adds employee-only submit, edit, and withdraw RPCs. These functions never
-- write stock_transactions, stock_ledger_entries, or warehouse balances.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.submit_stock_transaction(
  p_business_id UUID,
  p_warehouse_id UUID,
  p_transaction_type TEXT,
  p_transaction_date DATE,
  p_idempotency_key TEXT,
  p_items JSONB,
  p_request_payload_hash TEXT DEFAULT NULL,
  p_reference_number TEXT DEFAULT NULL,
  p_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor_id UUID;
  v_tx_type TEXT;
  v_idempotency_key TEXT;
  v_reference_number TEXT;
  v_notes TEXT;
  v_today_ist DATE;
  v_warehouse_status TEXT;
  v_role TEXT;
  v_item RECORD;
  v_commodity_id UUID;
  v_commodity_id_text TEXT;
  v_quantity_text TEXT;
  v_quantity_num NUMERIC;
  v_quantity NUMERIC(12, 3);
  v_unit TEXT;
  v_bag_weight_text TEXT;
  v_bag_weight_num NUMERIC;
  v_bag_weight NUMERIC(8, 3);
  v_source_id UUID;
  v_source_id_text TEXT;
  v_commodity_active BOOLEAN;
  v_source_status TEXT;
  v_source_commodity_id UUID;
  v_payload JSONB;
  v_payload_hash TEXT;
  v_supplied_hash TEXT;
  v_submission public.stock_transaction_submissions;
  v_snapshot JSONB;
  v_items_snapshot JSONB;
BEGIN
  v_actor_id := auth.uid();
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  IF p_business_id IS NULL OR p_warehouse_id IS NULL OR p_transaction_date IS NULL THEN
    RAISE EXCEPTION 'business_id, warehouse_id, and transaction_date are required.' USING ERRCODE = '22023';
  END IF;

  v_tx_type := pg_catalog.upper(pg_catalog.btrim(COALESCE(p_transaction_type, '')));
  IF v_tx_type NOT IN ('INWARD', 'OUTWARD') THEN
    RAISE EXCEPTION 'transaction_type must be INWARD or OUTWARD.' USING ERRCODE = '22023';
  END IF;

  v_today_ist := (pg_catalog.now() AT TIME ZONE 'Asia/Kolkata')::DATE;

  v_idempotency_key := NULLIF(pg_catalog.btrim(p_idempotency_key), '');
  IF v_idempotency_key IS NULL THEN
    RAISE EXCEPTION 'idempotency_key is required.' USING ERRCODE = '22023';
  END IF;

  v_reference_number := NULLIF(pg_catalog.btrim(p_reference_number), '');
  v_notes := NULLIF(pg_catalog.btrim(p_notes), '');

  SELECT pg_catalog.upper(bm.role::TEXT)
  INTO v_role
  FROM public.business_memberships bm
  WHERE bm.business_id = p_business_id
    AND bm.user_id = v_actor_id
    AND pg_catalog.upper(bm.status::TEXT) = 'ACTIVE'
  FOR SHARE;

  IF v_role IS DISTINCT FROM 'EMPLOYEE' THEN
    RAISE EXCEPTION 'An active EMPLOYEE membership is required.' USING ERRCODE = '42501';
  END IF;

  SELECT w.status
  INTO v_warehouse_status
  FROM public.warehouses w
  WHERE w.id = p_warehouse_id
    AND w.business_id = p_business_id
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Warehouse not found in the specified business.' USING ERRCODE = 'P0002';
  END IF;

  IF pg_catalog.upper(COALESCE(v_warehouse_status, '')) <> 'ACTIVE' THEN
    RAISE EXCEPTION 'Submissions require an ACTIVE warehouse.' USING ERRCODE = '22023';
  END IF;

  PERFORM 1
  FROM public.warehouse_assignments wa
  WHERE wa.business_id = p_business_id
    AND wa.user_id = v_actor_id
    AND wa.warehouse_id = p_warehouse_id
    AND pg_catalog.upper(wa.status::TEXT) = 'ACTIVE'
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'An active assignment to this warehouse is required.' USING ERRCODE = '42501';
  END IF;

  IF p_items IS NULL OR pg_catalog.jsonb_typeof(p_items) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'p_items must be a JSON array.' USING ERRCODE = '22023';
  END IF;

  IF pg_catalog.jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'At least one submission line item is required.' USING ERRCODE = '22023';
  END IF;

  IF pg_catalog.jsonb_array_length(p_items) > 200 THEN
    RAISE EXCEPTION 'A submission cannot contain more than 200 line items.' USING ERRCODE = '22023';
  END IF;

  DROP TABLE IF EXISTS pg_temp.tmp_submit_stock_lines;
  CREATE TEMP TABLE tmp_submit_stock_lines (
    line_order INTEGER NOT NULL,
    commodity_id UUID NOT NULL,
    entered_quantity NUMERIC(12, 3) NOT NULL,
    entered_unit TEXT NOT NULL,
    bag_weight_kg NUMERIC(8, 3),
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
      RAISE EXCEPTION 'entered_quantity must be greater than zero and at most 1,000,000 at line %.', v_item.line_order USING ERRCODE = '22023';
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
        RAISE EXCEPTION 'bag_weight_kg must be greater than zero and at most 10,000 at line %.', v_item.line_order USING ERRCODE = '22023';
      END IF;
      v_bag_weight := v_bag_weight_num::NUMERIC(8, 3);
    ELSE
      IF v_item.item ? 'bag_weight_kg'
         AND pg_catalog.jsonb_typeof(v_item.item->'bag_weight_kg') <> 'null' THEN
        RAISE EXCEPTION 'bag_weight_kg must be NULL for non-BAG units at line %.', v_item.line_order USING ERRCODE = '22023';
      END IF;
      v_bag_weight := NULL;
    END IF;

    v_source_id_text := NULLIF(pg_catalog.btrim(v_item.item->>'source_unregistered_submission_id'), '');
    IF v_source_id_text IS NULL THEN
      v_source_id := NULL;
    ELSE
      IF v_source_id_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
        RAISE EXCEPTION 'Invalid source_unregistered_submission_id at line %.', v_item.line_order USING ERRCODE = '22023';
      END IF;
      v_source_id := v_source_id_text::UUID;
    END IF;

    INSERT INTO pg_temp.tmp_submit_stock_lines (
      line_order, commodity_id, entered_quantity, entered_unit, bag_weight_kg, source_unregistered_submission_id
    )
    VALUES (
      v_item.line_order, v_commodity_id, v_quantity, v_unit, v_bag_weight, v_source_id
    );
  END LOOP;

  SELECT pg_catalog.jsonb_build_object(
    'business_id', p_business_id,
    'warehouse_id', p_warehouse_id,
    'transaction_type', v_tx_type,
    'transaction_date', p_transaction_date,
    'reference_number', v_reference_number,
    'notes', v_notes,
    'items', pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'commodity_id', l.commodity_id,
        'entered_quantity', l.entered_quantity,
        'entered_unit', l.entered_unit,
        'bag_weight_kg', l.bag_weight_kg,
        'source_unregistered_submission_id', l.source_unregistered_submission_id
      ) ORDER BY l.line_order
    )
  )
  INTO v_payload
  FROM pg_temp.tmp_submit_stock_lines l;
  v_payload_hash := pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(v_payload::TEXT, 'UTF8')), 'hex');
  v_supplied_hash := NULLIF(pg_catalog.lower(pg_catalog.btrim(p_request_payload_hash)), '');

  IF p_request_payload_hash IS NOT NULL
     AND (v_supplied_hash IS NULL OR v_supplied_hash !~ '^[0-9a-f]{64}$' OR v_supplied_hash <> v_payload_hash) THEN
    RAISE EXCEPTION 'request_payload_hash does not match the canonical submission payload.' USING ERRCODE = '22023';
  END IF;

  SELECT s.*
  INTO v_submission
  FROM public.stock_transaction_submissions s
  WHERE s.business_id = p_business_id
    AND s.submitted_by = v_actor_id
    AND s.idempotency_key = v_idempotency_key
  FOR UPDATE;

  IF FOUND THEN
    IF v_submission.request_payload_hash <> v_payload_hash THEN
      RAISE EXCEPTION 'Idempotency key has already been used with a different payload.' USING ERRCODE = 'P0409';
    END IF;
    SELECT COALESCE(
      pg_catalog.jsonb_agg(pg_catalog.to_jsonb(i) ORDER BY i.line_order),
      '[]'::JSONB
    )
    INTO v_items_snapshot
    FROM public.stock_transaction_submission_items i
    WHERE i.business_id = v_submission.business_id
      AND i.submission_id = v_submission.id;
    RETURN pg_catalog.jsonb_build_object(
      'idempotentReplay', TRUE,
      'submission', pg_catalog.to_jsonb(v_submission),
      'items', v_items_snapshot
    );
  END IF;

  IF p_transaction_date > v_today_ist THEN
    RAISE EXCEPTION 'Future transaction dates are not permitted.' USING ERRCODE = '22023';
  END IF;

  FOR v_item IN
    SELECT DISTINCT l.commodity_id
    FROM pg_temp.tmp_submit_stock_lines l
    ORDER BY l.commodity_id
  LOOP
    SELECT bc.is_active
    INTO v_commodity_active
    FROM public.business_commodities bc
    WHERE bc.id = v_item.commodity_id
      AND bc.business_id = p_business_id
    FOR SHARE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Commodity % does not belong to this business.', v_item.commodity_id USING ERRCODE = '22023';
    END IF;
    IF NOT COALESCE(v_commodity_active, FALSE) THEN
      RAISE EXCEPTION 'Inactive commodities cannot be submitted.' USING ERRCODE = '22023';
    END IF;

    PERFORM 1
    FROM public.warehouse_commodities wc
    WHERE wc.business_id = p_business_id
      AND wc.warehouse_id = p_warehouse_id
      AND wc.commodity_id = v_item.commodity_id
    FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Commodity % is not assigned to this warehouse.', v_item.commodity_id USING ERRCODE = '22023';
    END IF;
  END LOOP;

  FOR v_item IN
    SELECT l.line_order, l.commodity_id, l.source_unregistered_submission_id
    FROM pg_temp.tmp_submit_stock_lines l
    WHERE l.source_unregistered_submission_id IS NOT NULL
    ORDER BY l.source_unregistered_submission_id, l.line_order
  LOOP
    SELECT pg_catalog.upper(uc.status::TEXT), uc.resolved_commodity_id
    INTO v_source_status, v_source_commodity_id
    FROM public.unregistered_commodities uc
    WHERE uc.id = v_item.source_unregistered_submission_id
      AND uc.business_id = p_business_id
      AND uc.warehouse_id = p_warehouse_id
    FOR SHARE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Mapped source submission at line % was not found for this business and warehouse.', v_item.line_order USING ERRCODE = '22023';
    END IF;
    IF v_source_status <> 'MAPPED' OR v_source_commodity_id IS DISTINCT FROM v_item.commodity_id THEN
      RAISE EXCEPTION 'Source submission at line % must be MAPPED to the selected commodity.', v_item.line_order USING ERRCODE = '22023';
    END IF;
  END LOOP;

  INSERT INTO public.stock_transaction_submissions (
    business_id, warehouse_id, transaction_type, status, transaction_date,
    reference_number, notes, idempotency_key, request_payload_hash, submitted_by
  )
  VALUES (
    p_business_id, p_warehouse_id, v_tx_type, 'PENDING_APPROVAL', p_transaction_date,
    v_reference_number, v_notes, v_idempotency_key, v_payload_hash, v_actor_id
  )
  ON CONFLICT (business_id, submitted_by, idempotency_key) DO NOTHING
  RETURNING * INTO v_submission;

  IF NOT FOUND THEN
    SELECT s.*
    INTO v_submission
    FROM public.stock_transaction_submissions s
    WHERE s.business_id = p_business_id
      AND s.submitted_by = v_actor_id
      AND s.idempotency_key = v_idempotency_key
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Submission idempotency conflict could not be resolved.' USING ERRCODE = '40001';
    END IF;
    IF v_submission.request_payload_hash <> v_payload_hash THEN
      RAISE EXCEPTION 'Idempotency key has already been used with a different payload.' USING ERRCODE = 'P0409';
    END IF;
    SELECT COALESCE(
      pg_catalog.jsonb_agg(pg_catalog.to_jsonb(i) ORDER BY i.line_order),
      '[]'::JSONB
    )
    INTO v_items_snapshot
    FROM public.stock_transaction_submission_items i
    WHERE i.business_id = v_submission.business_id
      AND i.submission_id = v_submission.id;
    RETURN pg_catalog.jsonb_build_object(
      'idempotentReplay', TRUE,
      'submission', pg_catalog.to_jsonb(v_submission),
      'items', v_items_snapshot
    );
  END IF;

  INSERT INTO public.stock_transaction_submission_items (
    business_id, submission_id, warehouse_id, commodity_id, line_order,
    entered_quantity, entered_unit, bag_weight_kg, source_unregistered_submission_id
  )
  SELECT
    p_business_id, v_submission.id, p_warehouse_id, l.commodity_id, l.line_order,
    l.entered_quantity, l.entered_unit, l.bag_weight_kg, l.source_unregistered_submission_id
  FROM pg_temp.tmp_submit_stock_lines l
  ORDER BY l.line_order;

  SELECT pg_catalog.jsonb_build_object(
    'submission', pg_catalog.to_jsonb(s),
    'items', COALESCE(
      (
        SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(i) ORDER BY i.line_order)
        FROM public.stock_transaction_submission_items i
        WHERE i.business_id = s.business_id AND i.submission_id = s.id
      ),
      '[]'::JSONB
    )
  )
  INTO v_snapshot
  FROM public.stock_transaction_submissions s
  WHERE s.business_id = v_submission.business_id AND s.id = v_submission.id;

  INSERT INTO public.stock_transaction_reviews (
    business_id, submission_id, warehouse_id, event_type, actor_user_id, after_snapshot
  )
  VALUES (
    p_business_id, v_submission.id, p_warehouse_id, 'SUBMITTED', v_actor_id, v_snapshot
  );

  RETURN pg_catalog.jsonb_build_object(
    'idempotentReplay', FALSE,
    'submission', pg_catalog.to_jsonb(v_submission),
    'items', v_snapshot->'items'
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.edit_stock_transaction_submission(
  p_submission_id UUID,
  p_expected_updated_at TIMESTAMPTZ,
  p_transaction_date DATE,
  p_items JSONB,
  p_request_payload_hash TEXT DEFAULT NULL,
  p_reference_number TEXT DEFAULT NULL,
  p_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor_id UUID;
  v_submission public.stock_transaction_submissions;
  v_role TEXT;
  v_warehouse_status TEXT;
  v_today_ist DATE;
  v_reference_number TEXT;
  v_notes TEXT;
  v_item RECORD;
  v_commodity_id UUID;
  v_commodity_id_text TEXT;
  v_quantity_text TEXT;
  v_quantity_num NUMERIC;
  v_quantity NUMERIC(12, 3);
  v_unit TEXT;
  v_bag_weight_text TEXT;
  v_bag_weight_num NUMERIC;
  v_bag_weight NUMERIC(8, 3);
  v_source_id UUID;
  v_source_id_text TEXT;
  v_commodity_active BOOLEAN;
  v_source_status TEXT;
  v_source_commodity_id UUID;
  v_payload JSONB;
  v_payload_hash TEXT;
  v_supplied_hash TEXT;
  v_before_snapshot JSONB;
  v_after_snapshot JSONB;
BEGIN
  v_actor_id := auth.uid();
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;
  IF p_submission_id IS NULL OR p_expected_updated_at IS NULL OR p_transaction_date IS NULL THEN
    RAISE EXCEPTION 'submission_id, expected_updated_at, and transaction_date are required.' USING ERRCODE = '22023';
  END IF;

  SELECT s.*
  INTO v_submission
  FROM public.stock_transaction_submissions s
  WHERE s.id = p_submission_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Submission not found.' USING ERRCODE = 'P0002';
  END IF;
  IF v_submission.submitted_by <> v_actor_id THEN
    RAISE EXCEPTION 'Only the original submitter may edit this submission.' USING ERRCODE = '42501';
  END IF;
  IF v_submission.status <> 'PENDING_APPROVAL' THEN
    RAISE EXCEPTION 'Only PENDING_APPROVAL submissions can be edited.' USING ERRCODE = '55000';
  END IF;
  IF v_submission.updated_at <> p_expected_updated_at THEN
    RAISE EXCEPTION 'Submission changed since it was read; reload before editing.' USING ERRCODE = '40001';
  END IF;

  SELECT pg_catalog.upper(bm.role::TEXT)
  INTO v_role
  FROM public.business_memberships bm
  WHERE bm.business_id = v_submission.business_id
    AND bm.user_id = v_actor_id
    AND pg_catalog.upper(bm.status::TEXT) = 'ACTIVE'
  FOR SHARE;
  IF v_role IS DISTINCT FROM 'EMPLOYEE' THEN
    RAISE EXCEPTION 'An active EMPLOYEE membership is required.' USING ERRCODE = '42501';
  END IF;

  SELECT w.status
  INTO v_warehouse_status
  FROM public.warehouses w
  WHERE w.id = v_submission.warehouse_id
    AND w.business_id = v_submission.business_id
  FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Submission warehouse not found.' USING ERRCODE = 'P0002';
  END IF;
  IF pg_catalog.upper(COALESCE(v_warehouse_status, '')) <> 'ACTIVE' THEN
    RAISE EXCEPTION 'Submissions require an ACTIVE warehouse.' USING ERRCODE = '22023';
  END IF;

  PERFORM 1
  FROM public.warehouse_assignments wa
  WHERE wa.business_id = v_submission.business_id
    AND wa.user_id = v_actor_id
    AND wa.warehouse_id = v_submission.warehouse_id
    AND pg_catalog.upper(wa.status::TEXT) = 'ACTIVE'
  FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'An active assignment to this warehouse is required.' USING ERRCODE = '42501';
  END IF;

  v_today_ist := (pg_catalog.now() AT TIME ZONE 'Asia/Kolkata')::DATE;
  IF p_transaction_date > v_today_ist THEN
    RAISE EXCEPTION 'Future transaction dates are not permitted.' USING ERRCODE = '22023';
  END IF;
  v_reference_number := NULLIF(pg_catalog.btrim(p_reference_number), '');
  v_notes := NULLIF(pg_catalog.btrim(p_notes), '');

  IF p_items IS NULL OR pg_catalog.jsonb_typeof(p_items) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'p_items must be a JSON array.' USING ERRCODE = '22023';
  END IF;

  IF pg_catalog.jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'At least one submission line item is required.' USING ERRCODE = '22023';
  END IF;

  IF pg_catalog.jsonb_array_length(p_items) > 200 THEN
    RAISE EXCEPTION 'A submission cannot contain more than 200 line items.' USING ERRCODE = '22023';
  END IF;

  DROP TABLE IF EXISTS pg_temp.tmp_edit_stock_lines;
  CREATE TEMP TABLE tmp_edit_stock_lines (
    line_order INTEGER NOT NULL,
    commodity_id UUID NOT NULL,
    entered_quantity NUMERIC(12, 3) NOT NULL,
    entered_unit TEXT NOT NULL,
    bag_weight_kg NUMERIC(8, 3),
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
      RAISE EXCEPTION 'entered_quantity must be greater than zero and at most 1,000,000 at line %.', v_item.line_order USING ERRCODE = '22023';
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
        RAISE EXCEPTION 'bag_weight_kg must be greater than zero and at most 10,000 at line %.', v_item.line_order USING ERRCODE = '22023';
      END IF;
      v_bag_weight := v_bag_weight_num::NUMERIC(8, 3);
    ELSE
      IF v_item.item ? 'bag_weight_kg'
         AND pg_catalog.jsonb_typeof(v_item.item->'bag_weight_kg') <> 'null' THEN
        RAISE EXCEPTION 'bag_weight_kg must be NULL for non-BAG units at line %.', v_item.line_order USING ERRCODE = '22023';
      END IF;
      v_bag_weight := NULL;
    END IF;
    v_source_id_text := NULLIF(pg_catalog.btrim(v_item.item->>'source_unregistered_submission_id'), '');
    IF v_source_id_text IS NULL THEN
      v_source_id := NULL;
    ELSE
      IF v_source_id_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
        RAISE EXCEPTION 'Invalid source_unregistered_submission_id at line %.', v_item.line_order USING ERRCODE = '22023';
      END IF;
      v_source_id := v_source_id_text::UUID;
    END IF;
    INSERT INTO pg_temp.tmp_edit_stock_lines (
      line_order, commodity_id, entered_quantity, entered_unit, bag_weight_kg, source_unregistered_submission_id
    )
    VALUES (
      v_item.line_order, v_commodity_id, v_quantity, v_unit, v_bag_weight, v_source_id
    );
  END LOOP;

  SELECT pg_catalog.jsonb_build_object(
    'business_id', v_submission.business_id,
    'warehouse_id', v_submission.warehouse_id,
    'transaction_type', v_submission.transaction_type,
    'transaction_date', p_transaction_date,
    'reference_number', v_reference_number,
    'notes', v_notes,
    'items', pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'commodity_id', l.commodity_id,
        'entered_quantity', l.entered_quantity,
        'entered_unit', l.entered_unit,
        'bag_weight_kg', l.bag_weight_kg,
        'source_unregistered_submission_id', l.source_unregistered_submission_id
      ) ORDER BY l.line_order
    )
  )
  INTO v_payload
  FROM pg_temp.tmp_edit_stock_lines l;
  v_payload_hash := pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(v_payload::TEXT, 'UTF8')), 'hex');
  v_supplied_hash := NULLIF(pg_catalog.lower(pg_catalog.btrim(p_request_payload_hash)), '');
  IF p_request_payload_hash IS NOT NULL
     AND (v_supplied_hash IS NULL OR v_supplied_hash !~ '^[0-9a-f]{64}$' OR v_supplied_hash <> v_payload_hash) THEN
    RAISE EXCEPTION 'request_payload_hash does not match the canonical submission payload.' USING ERRCODE = '22023';
  END IF;

  FOR v_item IN
    SELECT DISTINCT l.commodity_id
    FROM pg_temp.tmp_edit_stock_lines l
    ORDER BY l.commodity_id
  LOOP
    SELECT bc.is_active
    INTO v_commodity_active
    FROM public.business_commodities bc
    WHERE bc.id = v_item.commodity_id
      AND bc.business_id = v_submission.business_id
    FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Commodity % does not belong to this business.', v_item.commodity_id USING ERRCODE = '22023';
    END IF;
    IF NOT COALESCE(v_commodity_active, FALSE) THEN
      RAISE EXCEPTION 'Inactive commodities cannot be submitted.' USING ERRCODE = '22023';
    END IF;
    PERFORM 1
    FROM public.warehouse_commodities wc
    WHERE wc.business_id = v_submission.business_id
      AND wc.warehouse_id = v_submission.warehouse_id
      AND wc.commodity_id = v_item.commodity_id
    FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Commodity % is not assigned to this warehouse.', v_item.commodity_id USING ERRCODE = '22023';
    END IF;
  END LOOP;

  FOR v_item IN
    SELECT l.line_order, l.commodity_id, l.source_unregistered_submission_id
    FROM pg_temp.tmp_edit_stock_lines l
    WHERE l.source_unregistered_submission_id IS NOT NULL
    ORDER BY l.source_unregistered_submission_id, l.line_order
  LOOP
    SELECT pg_catalog.upper(uc.status::TEXT), uc.resolved_commodity_id
    INTO v_source_status, v_source_commodity_id
    FROM public.unregistered_commodities uc
    WHERE uc.id = v_item.source_unregistered_submission_id
      AND uc.business_id = v_submission.business_id
      AND uc.warehouse_id = v_submission.warehouse_id
    FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Mapped source submission at line % was not found for this business and warehouse.', v_item.line_order USING ERRCODE = '22023';
    END IF;
    IF v_source_status <> 'MAPPED' OR v_source_commodity_id IS DISTINCT FROM v_item.commodity_id THEN
      RAISE EXCEPTION 'Source submission at line % must be MAPPED to the selected commodity.', v_item.line_order USING ERRCODE = '22023';
    END IF;
  END LOOP;

  SELECT pg_catalog.jsonb_build_object(
    'submission', pg_catalog.to_jsonb(s),
    'items', COALESCE(
      (
        SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(i) ORDER BY i.line_order)
        FROM public.stock_transaction_submission_items i
        WHERE i.business_id = s.business_id AND i.submission_id = s.id
      ),
      '[]'::JSONB
    )
  )
  INTO v_before_snapshot
  FROM public.stock_transaction_submissions s
  WHERE s.business_id = v_submission.business_id AND s.id = v_submission.id;

  DELETE FROM public.stock_transaction_submission_items i
  WHERE i.business_id = v_submission.business_id
    AND i.submission_id = v_submission.id;

  INSERT INTO public.stock_transaction_submission_items (
    business_id, submission_id, warehouse_id, commodity_id, line_order,
    entered_quantity, entered_unit, bag_weight_kg, source_unregistered_submission_id
  )
  SELECT
    v_submission.business_id, v_submission.id, v_submission.warehouse_id, l.commodity_id, l.line_order,
    l.entered_quantity, l.entered_unit, l.bag_weight_kg, l.source_unregistered_submission_id
  FROM pg_temp.tmp_edit_stock_lines l
  ORDER BY l.line_order;

  UPDATE public.stock_transaction_submissions s
  SET
    transaction_date = p_transaction_date,
    reference_number = v_reference_number,
    notes = v_notes,
    request_payload_hash = v_payload_hash,
    updated_at = GREATEST(pg_catalog.clock_timestamp(), s.updated_at + INTERVAL '1 microsecond')
  WHERE s.business_id = v_submission.business_id
    AND s.id = v_submission.id
  RETURNING s.* INTO v_submission;

  SELECT pg_catalog.jsonb_build_object(
    'submission', pg_catalog.to_jsonb(s),
    'items', COALESCE(
      (
        SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(i) ORDER BY i.line_order)
        FROM public.stock_transaction_submission_items i
        WHERE i.business_id = s.business_id AND i.submission_id = s.id
      ),
      '[]'::JSONB
    )
  )
  INTO v_after_snapshot
  FROM public.stock_transaction_submissions s
  WHERE s.business_id = v_submission.business_id AND s.id = v_submission.id;

  INSERT INTO public.stock_transaction_reviews (
    business_id, submission_id, warehouse_id, event_type, actor_user_id,
    before_snapshot, after_snapshot
  )
  VALUES (
    v_submission.business_id, v_submission.id, v_submission.warehouse_id, 'EDITED', v_actor_id,
    v_before_snapshot, v_after_snapshot
  );

  RETURN pg_catalog.jsonb_build_object(
    'submission', pg_catalog.to_jsonb(v_submission),
    'items', v_after_snapshot->'items'
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.withdraw_stock_transaction_submission(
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
  v_role TEXT;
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
  IF v_submission.submitted_by <> v_actor_id THEN
    RAISE EXCEPTION 'Only the original submitter may withdraw this submission.' USING ERRCODE = '42501';
  END IF;
  IF v_submission.status <> 'PENDING_APPROVAL' THEN
    RAISE EXCEPTION 'Only PENDING_APPROVAL submissions can be withdrawn.' USING ERRCODE = '55000';
  END IF;

  SELECT pg_catalog.upper(bm.role::TEXT)
  INTO v_role
  FROM public.business_memberships bm
  WHERE bm.business_id = v_submission.business_id
    AND bm.user_id = v_actor_id
    AND pg_catalog.upper(bm.status::TEXT) = 'ACTIVE'
  FOR SHARE;
  IF v_role IS DISTINCT FROM 'EMPLOYEE' THEN
    RAISE EXCEPTION 'An active EMPLOYEE membership is required.' USING ERRCODE = '42501';
  END IF;

  PERFORM 1
  FROM public.warehouse_assignments wa
  WHERE wa.business_id = v_submission.business_id
    AND wa.user_id = v_actor_id
    AND wa.warehouse_id = v_submission.warehouse_id
    AND pg_catalog.upper(wa.status::TEXT) = 'ACTIVE'
  FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'An active assignment to this warehouse is required.' USING ERRCODE = '42501';
  END IF;

  SELECT pg_catalog.jsonb_build_object(
    'submission', pg_catalog.to_jsonb(s),
    'items', COALESCE(
      (
        SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(i) ORDER BY i.line_order)
        FROM public.stock_transaction_submission_items i
        WHERE i.business_id = s.business_id AND i.submission_id = s.id
      ),
      '[]'::JSONB
    )
  )
  INTO v_before_snapshot
  FROM public.stock_transaction_submissions s
  WHERE s.business_id = v_submission.business_id AND s.id = v_submission.id;

  UPDATE public.stock_transaction_submissions s
  SET status = 'WITHDRAWN', updated_at = pg_catalog.clock_timestamp()
  WHERE s.business_id = v_submission.business_id
    AND s.id = v_submission.id
  RETURNING s.* INTO v_submission;

  SELECT pg_catalog.jsonb_build_object(
    'submission', pg_catalog.to_jsonb(s),
    'items', COALESCE(
      (
        SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(i) ORDER BY i.line_order)
        FROM public.stock_transaction_submission_items i
        WHERE i.business_id = s.business_id AND i.submission_id = s.id
      ),
      '[]'::JSONB
    )
  )
  INTO v_after_snapshot
  FROM public.stock_transaction_submissions s
  WHERE s.business_id = v_submission.business_id AND s.id = v_submission.id;

  INSERT INTO public.stock_transaction_reviews (
    business_id, submission_id, warehouse_id, event_type, actor_user_id,
    before_snapshot, after_snapshot
  )
  VALUES (
    v_submission.business_id, v_submission.id, v_submission.warehouse_id, 'WITHDRAWN', v_actor_id,
    v_before_snapshot, v_after_snapshot
  );

  RETURN pg_catalog.jsonb_build_object(
    'submission', pg_catalog.to_jsonb(v_submission),
    'items', v_after_snapshot->'items'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.submit_stock_transaction(UUID, UUID, TEXT, DATE, TEXT, JSONB, TEXT, TEXT, TEXT)
  FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.submit_stock_transaction(UUID, UUID, TEXT, DATE, TEXT, JSONB, TEXT, TEXT, TEXT)
  TO authenticated;

REVOKE ALL ON FUNCTION public.edit_stock_transaction_submission(UUID, TIMESTAMPTZ, DATE, JSONB, TEXT, TEXT, TEXT)
  FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.edit_stock_transaction_submission(UUID, TIMESTAMPTZ, DATE, JSONB, TEXT, TEXT, TEXT)
  TO authenticated;

REVOKE ALL ON FUNCTION public.withdraw_stock_transaction_submission(UUID)
  FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.withdraw_stock_transaction_submission(UUID)
  TO authenticated;
