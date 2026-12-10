-- ============================================================================
-- DhaanyaOS Stock Ledger — Migration 2A: Core Stock Posting RPC (Option A)
-- ============================================================================
-- Implements:
--   public.post_stock_transaction(...)
--
-- Security Model:
--   - Called from Express via createUserSupabaseClient(token) after requireAuth.
--   - Actor identity is derived exclusively from auth.uid() (no p_actor_user_id).
--   - SECURITY DEFINER with SET search_path = '' and fully qualified references.
--   - EXECUTE revoked from PUBLIC and anon; granted to authenticated only.
--   - Direct INSERT/UPDATE/DELETE remain revoked on all 8 stock-ledger tables.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.post_stock_transaction(
  p_business_id UUID,
  p_warehouse_id UUID,
  p_transaction_type TEXT,
  p_transaction_date DATE,
  p_reference_number TEXT DEFAULT NULL,
  p_notes TEXT DEFAULT NULL,
  p_idempotency_key TEXT DEFAULT NULL,
  p_request_payload_hash TEXT DEFAULT NULL,
  p_items JSONB DEFAULT '[]'::JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor_id UUID;
  v_tx_type TEXT;
  v_today_ist DATE;
  v_ref_number TEXT;
  v_notes TEXT;
  v_idempotency_key TEXT;
  v_payload_hash TEXT;
  v_wh_status TEXT;

  v_existing_tx public.stock_transactions;
  v_existing_entries JSONB;
  v_constraint_name TEXT;

  v_item RECORD;
  v_comm_id_text TEXT;
  v_comm_id UUID;
  v_qty_text TEXT;
  v_qty_num NUMERIC;
  v_entered_qty NUMERIC(12, 3);
  v_unit TEXT;
  v_bag_text TEXT;
  v_bag_num NUMERIC;
  v_bag_weight NUMERIC(8, 3);
  v_factor NUMERIC(11, 6);
  v_norm_kg NUMERIC;
  v_qty_kg NUMERIC(18, 3);
  v_sub_id_text TEXT;
  v_sub_id UUID;

  v_comm_active BOOLEAN;
  v_sub_row public.unregistered_commodities;
  v_dup_comm UUID;

  v_next_doc_num BIGINT;
  v_doc_number TEXT;
  v_tx_row public.stock_transactions;
  v_direction SMALLINT;

  v_bal_rec RECORD;
  v_curr_bal_kg NUMERIC(20, 3);
  v_delta_kg NUMERIC(20, 3);
  v_new_bal_kg NUMERIC;

  v_line_rec RECORD;
  v_inserted_entry_id UUID;
  v_curr_comm_for_last UUID := NULL;
  v_last_entry_id UUID := NULL;
  v_entries_json JSONB;
BEGIN
  -- 1. Derive authoritative actor from verified JWT
  v_actor_id := auth.uid();
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required.'
      USING ERRCODE = '42501';
  END IF;

  -- 2. Validate required parameters
  IF p_business_id IS NULL OR p_warehouse_id IS NULL THEN
    RAISE EXCEPTION 'business_id and warehouse_id are required.'
      USING ERRCODE = '22023';
  END IF;

  v_tx_type := pg_catalog.upper(pg_catalog.btrim(COALESCE(p_transaction_type, '')));
  IF v_tx_type NOT IN ('OPENING', 'INWARD', 'OUTWARD') THEN
    RAISE EXCEPTION 'Invalid transaction_type. Must be OPENING, INWARD, or OUTWARD.'
      USING ERRCODE = '22023';
  END IF;

  IF p_transaction_date IS NULL THEN
    RAISE EXCEPTION 'transaction_date is required.'
      USING ERRCODE = '22023';
  END IF;

  v_today_ist := (pg_catalog.now() AT TIME ZONE 'Asia/Kolkata')::DATE;
  IF p_transaction_date > v_today_ist THEN
    RAISE EXCEPTION 'Future transaction dates are not permitted (Asia/Kolkata current date: %).', v_today_ist
      USING ERRCODE = '22023';
  END IF;

  v_idempotency_key := NULLIF(pg_catalog.btrim(p_idempotency_key), '');
  IF v_idempotency_key IS NULL THEN
    RAISE EXCEPTION 'idempotency_key is required.'
      USING ERRCODE = '22023';
  END IF;

  v_payload_hash := NULLIF(pg_catalog.lower(pg_catalog.btrim(p_request_payload_hash)), '');
  IF v_payload_hash IS NULL OR v_payload_hash !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'A valid 64-character lowercase SHA-256 request_payload_hash is required.'
      USING ERRCODE = '22023';
  END IF;

  v_ref_number := NULLIF(pg_catalog.btrim(p_reference_number), '');
  v_notes := NULLIF(pg_catalog.btrim(p_notes), '');

  IF p_items IS NULL
     OR pg_catalog.jsonb_typeof(p_items) <> 'array'
     OR pg_catalog.jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'At least one transaction line item is required.'
      USING ERRCODE = '22023';
  END IF;

  -- 3. Authorization: ACTIVE OWNER or ADMIN membership required
  IF NOT COALESCE(public.has_business_role(p_business_id, ARRAY['OWNER', 'ADMIN']), FALSE) THEN
    RAISE EXCEPTION 'Only ACTIVE OWNER and ADMIN members can post stock transactions directly.'
      USING ERRCODE = '42501';
  END IF;

  -- 4. Verify warehouse belongs to business and is ACTIVE
  SELECT w.status
  INTO v_wh_status
  FROM public.warehouses w
  WHERE w.id = p_warehouse_id
    AND w.business_id = p_business_id
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Warehouse not found in your business.'
      USING ERRCODE = 'P0002';
  END IF;

  IF pg_catalog.upper(COALESCE(v_wh_status, '')) <> 'ACTIVE' THEN
    RAISE EXCEPTION 'Stock transactions can only be posted to ACTIVE warehouses.'
      USING ERRCODE = '22023';
  END IF;

  -- 5. Fast-path idempotency lookup
  SELECT st.*
  INTO v_existing_tx
  FROM public.stock_transactions st
  WHERE st.business_id = p_business_id
    AND st.created_by = v_actor_id
    AND st.idempotency_key = v_idempotency_key;

  IF FOUND THEN
    IF v_existing_tx.request_payload_hash <> v_payload_hash THEN
      RAISE EXCEPTION 'Idempotency key has already been used with a different request payload.'
        USING ERRCODE = 'P0409';
    END IF;

    SELECT COALESCE(
      pg_catalog.jsonb_agg(pg_catalog.to_jsonb(sle) ORDER BY sle.commodity_id ASC, sle.id ASC),
      '[]'::JSONB
    )
    INTO v_existing_entries
    FROM public.stock_ledger_entries sle
    WHERE sle.business_id = p_business_id
      AND sle.transaction_id = v_existing_tx.id;

    RETURN pg_catalog.jsonb_build_object(
      'idempotentReplay', TRUE,
      'transaction', pg_catalog.to_jsonb(v_existing_tx),
      'entries', v_existing_entries
    );
  END IF;

  -- 6. Parse, validate, and normalize all line items (strictly NUMERIC)
  DROP TABLE IF EXISTS pg_temp.tmp_post_stock_lines;
  CREATE TEMP TABLE tmp_post_stock_lines (
    line_index INTEGER NOT NULL,
    commodity_id UUID NOT NULL,
    entered_quantity NUMERIC(12, 3) NOT NULL,
    entered_unit TEXT NOT NULL,
    bag_weight_kg NUMERIC(8, 3),
    conversion_factor_to_kg NUMERIC(11, 6) NOT NULL,
    quantity_kg NUMERIC(18, 3) NOT NULL,
    source_unregistered_submission_id UUID
  ) ON COMMIT DROP;

  FOR v_item IN
    SELECT elem.value AS obj, elem.ordinality::INTEGER AS ord
    FROM pg_catalog.jsonb_array_elements(p_items) WITH ORDINALITY AS elem(value, ordinality)
  LOOP
    IF pg_catalog.jsonb_typeof(v_item.obj) <> 'object' THEN
      RAISE EXCEPTION 'Each line item at index % must be a JSON object.', v_item.ord
        USING ERRCODE = '22023';
    END IF;

    -- commodity_id
    v_comm_id_text := NULLIF(pg_catalog.btrim(v_item.obj->>'commodity_id'), '');
    IF v_comm_id_text IS NULL
       OR v_comm_id_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
      RAISE EXCEPTION 'Invalid commodity_id at line %.', v_item.ord
        USING ERRCODE = '22023';
    END IF;
    v_comm_id := v_comm_id_text::UUID;

    -- entered_quantity (max 3 decimal places, > 0 and <= 1,000,000)
    IF (v_item.obj->'entered_quantity') IS NULL
       OR pg_catalog.jsonb_typeof(v_item.obj->'entered_quantity') NOT IN ('number', 'string') THEN
      RAISE EXCEPTION 'entered_quantity is required at line %.', v_item.ord
        USING ERRCODE = '22023';
    END IF;

    v_qty_text := pg_catalog.btrim(v_item.obj->>'entered_quantity');
    IF v_qty_text !~ '^[0-9]+(\.[0-9]{1,3})?$' THEN
      RAISE EXCEPTION 'entered_quantity at line % must be a positive decimal with at most 3 decimal places.', v_item.ord
        USING ERRCODE = '22023';
    END IF;

    v_qty_num := v_qty_text::NUMERIC;
    IF v_qty_num <= 0 OR v_qty_num > 1000000.000 THEN
      RAISE EXCEPTION 'entered_quantity at line % must be > 0 and <= 1,000,000.', v_item.ord
        USING ERRCODE = '22023';
    END IF;
    v_entered_qty := v_qty_num::NUMERIC(12, 3);

    -- entered_unit
    v_unit := pg_catalog.upper(pg_catalog.btrim(COALESCE(v_item.obj->>'entered_unit', '')));
    IF v_unit NOT IN ('KG', 'QUINTAL', 'METRIC_TONNE', 'BAG') THEN
      RAISE EXCEPTION 'Invalid entered_unit "%" at line %.', v_unit, v_item.ord
        USING ERRCODE = '22023';
    END IF;

    -- bag_weight_kg & conversion_factor_to_kg
    IF v_unit = 'BAG' THEN
      IF (v_item.obj->'bag_weight_kg') IS NULL
         OR pg_catalog.jsonb_typeof(v_item.obj->'bag_weight_kg') NOT IN ('number', 'string') THEN
        RAISE EXCEPTION 'bag_weight_kg is required for BAG unit at line %.', v_item.ord
          USING ERRCODE = '22023';
      END IF;

      v_bag_text := pg_catalog.btrim(v_item.obj->>'bag_weight_kg');
      IF v_bag_text !~ '^[0-9]+(\.[0-9]{1,3})?$' THEN
        RAISE EXCEPTION 'bag_weight_kg at line % must be a positive decimal with at most 3 decimal places.', v_item.ord
          USING ERRCODE = '22023';
      END IF;

      v_bag_num := v_bag_text::NUMERIC;
      IF v_bag_num <= 0 OR v_bag_num > 10000.000 THEN
        RAISE EXCEPTION 'bag_weight_kg at line % must be > 0 and <= 10,000 kg.', v_item.ord
          USING ERRCODE = '22023';
      END IF;

      v_bag_weight := v_bag_num::NUMERIC(8, 3);
      v_factor := v_bag_weight::NUMERIC(11, 6);
    ELSE
      IF (v_item.obj->'bag_weight_kg') IS NOT NULL
         AND pg_catalog.jsonb_typeof(v_item.obj->'bag_weight_kg') <> 'null' THEN
        RAISE EXCEPTION 'bag_weight_kg must be NULL for non-BAG unit "%" at line %.', v_unit, v_item.ord
          USING ERRCODE = '22023';
      END IF;

      v_bag_weight := NULL;
      v_factor := CASE v_unit
        WHEN 'KG' THEN 1.000000
        WHEN 'QUINTAL' THEN 100.000000
        WHEN 'METRIC_TONNE' THEN 1000.000000
      END;
    END IF;

    -- Server-calculated normalized quantity in KG
    v_norm_kg := pg_catalog.round(v_entered_qty * v_factor, 3);
    IF v_norm_kg <= 0 THEN
      RAISE EXCEPTION 'Normalized quantity_kg at line % must be greater than zero.', v_item.ord
        USING ERRCODE = '22023';
    END IF;
    IF v_norm_kg > 999999999999999.999 THEN
      RAISE EXCEPTION 'Normalized quantity_kg at line % exceeds NUMERIC(18,3) precision.', v_item.ord
        USING ERRCODE = '22003';
    END IF;
    v_qty_kg := v_norm_kg::NUMERIC(18, 3);

    -- Optional source_unregistered_submission_id
    v_sub_id_text := NULLIF(pg_catalog.btrim(v_item.obj->>'source_unregistered_submission_id'), '');
    IF v_sub_id_text IS NOT NULL THEN
      IF v_sub_id_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
        RAISE EXCEPTION 'Invalid source_unregistered_submission_id at line %.', v_item.ord
          USING ERRCODE = '22023';
      END IF;
      v_sub_id := v_sub_id_text::UUID;
    ELSE
      v_sub_id := NULL;
    END IF;

    INSERT INTO pg_temp.tmp_post_stock_lines (
      line_index,
      commodity_id,
      entered_quantity,
      entered_unit,
      bag_weight_kg,
      conversion_factor_to_kg,
      quantity_kg,
      source_unregistered_submission_id
    )
    VALUES (
      v_item.ord,
      v_comm_id,
      v_entered_qty,
      v_unit,
      v_bag_weight,
      v_factor,
      v_qty_kg,
      v_sub_id
    );
  END LOOP;

  -- For OPENING transactions, duplicate commodity lines are prohibited
  IF v_tx_type = 'OPENING' THEN
    SELECT t.commodity_id
    INTO v_dup_comm
    FROM pg_temp.tmp_post_stock_lines t
    GROUP BY t.commodity_id
    HAVING pg_catalog.count(*) > 1
    LIMIT 1;

    IF FOUND THEN
      RAISE EXCEPTION 'Duplicate commodity lines are not permitted in an OPENING transaction (commodity %).', v_dup_comm
        USING ERRCODE = '22023';
    END IF;
  END IF;

  -- 7. Validate every commodity, warehouse assignment, and optional mapped source submission
  FOR v_bal_rec IN
    SELECT DISTINCT t.commodity_id
    FROM pg_temp.tmp_post_stock_lines t
    ORDER BY t.commodity_id ASC
  LOOP
    SELECT bc.is_active
    INTO v_comm_active
    FROM public.business_commodities bc
    WHERE bc.id = v_bal_rec.commodity_id
      AND bc.business_id = p_business_id
    FOR SHARE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Commodity % does not belong to your business.', v_bal_rec.commodity_id
        USING ERRCODE = '22023';
    END IF;

    IF NOT COALESCE(v_comm_active, FALSE) THEN
      RAISE EXCEPTION 'Inactive commodity % cannot be used in stock transactions.', v_bal_rec.commodity_id
        USING ERRCODE = '22023';
    END IF;

    IF NOT EXISTS (
      SELECT 1
      FROM public.warehouse_commodities wc
      WHERE wc.business_id = p_business_id
        AND wc.warehouse_id = p_warehouse_id
        AND wc.commodity_id = v_bal_rec.commodity_id
      FOR SHARE
    ) THEN
      RAISE EXCEPTION 'Commodity % is not assigned to warehouse %.', v_bal_rec.commodity_id, p_warehouse_id
        USING ERRCODE = '22023';
    END IF;
  END LOOP;

  FOR v_line_rec IN
    SELECT t.line_index, t.commodity_id, t.source_unregistered_submission_id
    FROM pg_temp.tmp_post_stock_lines t
    WHERE t.source_unregistered_submission_id IS NOT NULL
    ORDER BY t.line_index ASC
  LOOP
    SELECT uc.*
    INTO v_sub_row
    FROM public.unregistered_commodities uc
    WHERE uc.id = v_line_rec.source_unregistered_submission_id
      AND uc.business_id = p_business_id
    FOR SHARE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Unregistered commodity submission % not found in your business.', v_line_rec.source_unregistered_submission_id
        USING ERRCODE = '22023';
    END IF;

    IF v_sub_row.warehouse_id <> p_warehouse_id THEN
      RAISE EXCEPTION 'Unregistered commodity submission % belongs to a different warehouse.', v_line_rec.source_unregistered_submission_id
        USING ERRCODE = '22023';
    END IF;

    IF pg_catalog.upper(COALESCE(v_sub_row.status, '')) <> 'MAPPED' THEN
      RAISE EXCEPTION 'Unregistered commodity submission % must have status MAPPED.', v_line_rec.source_unregistered_submission_id
        USING ERRCODE = '22023';
    END IF;

    IF v_sub_row.resolved_commodity_id IS DISTINCT FROM v_line_rec.commodity_id THEN
      RAISE EXCEPTION 'Unregistered commodity submission % does not resolve to commodity %.', v_line_rec.source_unregistered_submission_id, v_line_rec.commodity_id
        USING ERRCODE = '22023';
    END IF;
  END LOOP;

  -- 8. Subtransaction: Sequence allocation + Transaction header insert + Race-safe idempotency
  BEGIN
    INSERT INTO public.stock_document_sequences (business_id, last_number, updated_at)
    VALUES (p_business_id, 0, pg_catalog.now())
    ON CONFLICT (business_id) DO NOTHING;

    UPDATE public.stock_document_sequences
    SET
      last_number = last_number + 1,
      updated_at = pg_catalog.now()
    WHERE business_id = p_business_id
    RETURNING last_number INTO v_next_doc_num;

    v_doc_number := 'STK-' ||
      CASE
        WHEN v_next_doc_num < 1000000
          THEN pg_catalog.lpad(v_next_doc_num::TEXT, 6, '0')
        ELSE v_next_doc_num::TEXT
      END;

    INSERT INTO public.stock_transactions (
      business_id,
      warehouse_id,
      document_number,
      transaction_type,
      status,
      transaction_date,
      reference_number,
      notes,
      idempotency_key,
      request_payload_hash,
      reverses_transaction_id,
      transfer_id,
      created_by
    )
    VALUES (
      p_business_id,
      p_warehouse_id,
      v_doc_number,
      v_tx_type,
      'POSTED',
      p_transaction_date,
      v_ref_number,
      v_notes,
      v_idempotency_key,
      v_payload_hash,
      NULL,
      NULL,
      v_actor_id
    )
    RETURNING * INTO v_tx_row;
  EXCEPTION
    WHEN unique_violation THEN
      GET STACKED DIAGNOSTICS v_constraint_name = CONSTRAINT_NAME;
      IF v_constraint_name <> 'uq_stock_tx_idempotency' THEN
        RAISE;
      END IF;

      SELECT st.*
      INTO v_existing_tx
      FROM public.stock_transactions st
      WHERE st.business_id = p_business_id
        AND st.created_by = v_actor_id
        AND st.idempotency_key = v_idempotency_key;

      IF NOT FOUND THEN
        RAISE;
      END IF;

      IF v_existing_tx.request_payload_hash <> v_payload_hash THEN
        RAISE EXCEPTION 'Idempotency key has already been used with a different request payload.'
          USING ERRCODE = 'P0409';
      END IF;

      SELECT COALESCE(
        pg_catalog.jsonb_agg(pg_catalog.to_jsonb(sle) ORDER BY sle.commodity_id ASC, sle.id ASC),
        '[]'::JSONB
      )
      INTO v_existing_entries
      FROM public.stock_ledger_entries sle
      WHERE sle.business_id = p_business_id
        AND sle.transaction_id = v_existing_tx.id;

      RETURN pg_catalog.jsonb_build_object(
        'idempotentReplay', TRUE,
        'transaction', pg_catalog.to_jsonb(v_existing_tx),
        'entries', v_existing_entries
      );
  END;

  v_direction := CASE WHEN v_tx_type = 'OUTWARD' THEN -1 ELSE 1 END;

  -- 9. Ensure balance rows exist, lock in ascending commodity UUID order, and validate totals
  FOR v_bal_rec IN
    SELECT
      t.commodity_id,
      pg_catalog.sum(t.quantity_kg) AS agg_qty_kg
    FROM pg_temp.tmp_post_stock_lines t
    GROUP BY t.commodity_id
    ORDER BY t.commodity_id ASC
  LOOP
    IF v_bal_rec.agg_qty_kg > 99999999999999999.999 THEN
      RAISE EXCEPTION 'Aggregated quantity for commodity % exceeds NUMERIC(20,3) precision.', v_bal_rec.commodity_id
        USING ERRCODE = '22003';
    END IF;

    INSERT INTO public.warehouse_commodity_balances (
      business_id,
      warehouse_id,
      commodity_id,
      available_quantity_kg,
      updated_at
    )
    VALUES (
      p_business_id,
      p_warehouse_id,
      v_bal_rec.commodity_id,
      0,
      pg_catalog.now()
    )
    ON CONFLICT (business_id, warehouse_id, commodity_id) DO NOTHING;

    SELECT b.available_quantity_kg
    INTO v_curr_bal_kg
    FROM public.warehouse_commodity_balances b
    WHERE b.business_id = p_business_id
      AND b.warehouse_id = p_warehouse_id
      AND b.commodity_id = v_bal_rec.commodity_id
    FOR UPDATE;

    IF v_tx_type = 'OPENING' THEN
      IF EXISTS (
        SELECT 1
        FROM public.warehouse_opening_stocks wos
        WHERE wos.business_id = p_business_id
          AND wos.warehouse_id = p_warehouse_id
          AND wos.commodity_id = v_bal_rec.commodity_id
      ) THEN
        RAISE EXCEPTION 'Opening stock already exists for commodity % in warehouse %.', v_bal_rec.commodity_id, p_warehouse_id
          USING ERRCODE = '23505';
      END IF;
    END IF;

    v_delta_kg := v_bal_rec.agg_qty_kg::NUMERIC(20, 3) * v_direction;
    v_new_bal_kg := v_curr_bal_kg + v_delta_kg;

    IF v_new_bal_kg < 0 THEN
      RAISE EXCEPTION 'Insufficient stock for commodity % in warehouse %. Available: % kg, required: % kg.',
        v_bal_rec.commodity_id, p_warehouse_id, v_curr_bal_kg, v_bal_rec.agg_qty_kg
        USING ERRCODE = 'P0422';
    END IF;

    IF v_new_bal_kg > 99999999999999999.999 THEN
      RAISE EXCEPTION 'Resulting balance for commodity % exceeds NUMERIC(20,3) precision.', v_bal_rec.commodity_id
        USING ERRCODE = '22003';
    END IF;
  END LOOP;

  -- 10. Insert ledger entries in deterministic (commodity_id ASC, line_index ASC) order,
  --     register OPENING entries, and update each commodity balance once with its final entry ID.
  FOR v_line_rec IN
    SELECT *
    FROM pg_temp.tmp_post_stock_lines t
    ORDER BY t.commodity_id ASC, t.line_index ASC
  LOOP
    IF v_curr_comm_for_last IS NOT NULL AND v_curr_comm_for_last <> v_line_rec.commodity_id THEN
      UPDATE public.warehouse_commodity_balances b
      SET
        available_quantity_kg = b.available_quantity_kg + (
          SELECT (pg_catalog.sum(t2.quantity_kg) * v_direction)::NUMERIC(20, 3)
          FROM pg_temp.tmp_post_stock_lines t2
          WHERE t2.commodity_id = v_curr_comm_for_last
        ),
        last_ledger_entry_id = v_last_entry_id,
        updated_at = pg_catalog.now()
      WHERE b.business_id = p_business_id
        AND b.warehouse_id = p_warehouse_id
        AND b.commodity_id = v_curr_comm_for_last;
    END IF;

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
      conversion_factor_to_kg,
      quantity_kg,
      reverses_entry_id,
      source_unregistered_submission_id,
      created_by
    )
    VALUES (
      p_business_id,
      v_tx_row.id,
      p_warehouse_id,
      v_line_rec.commodity_id,
      v_tx_type,
      v_direction,
      v_line_rec.entered_quantity,
      v_line_rec.entered_unit,
      v_line_rec.bag_weight_kg,
      v_line_rec.conversion_factor_to_kg,
      v_line_rec.quantity_kg,
      NULL,
      v_line_rec.source_unregistered_submission_id,
      v_actor_id
    )
    RETURNING id INTO v_inserted_entry_id;

    IF v_tx_type = 'OPENING' THEN
      INSERT INTO public.warehouse_opening_stocks (
        business_id,
        warehouse_id,
        commodity_id,
        opening_transaction_id,
        opening_entry_id,
        opening_entry_type,
        created_by
      )
      VALUES (
        p_business_id,
        p_warehouse_id,
        v_line_rec.commodity_id,
        v_tx_row.id,
        v_inserted_entry_id,
        'OPENING',
        v_actor_id
      );
    END IF;

    v_curr_comm_for_last := v_line_rec.commodity_id;
    v_last_entry_id := v_inserted_entry_id;
  END LOOP;

  -- Update the final commodity's balance
  IF v_curr_comm_for_last IS NOT NULL THEN
    UPDATE public.warehouse_commodity_balances b
    SET
      available_quantity_kg = b.available_quantity_kg + (
        SELECT (pg_catalog.sum(t2.quantity_kg) * v_direction)::NUMERIC(20, 3)
        FROM pg_temp.tmp_post_stock_lines t2
        WHERE t2.commodity_id = v_curr_comm_for_last
      ),
      last_ledger_entry_id = v_last_entry_id,
      updated_at = pg_catalog.now()
    WHERE b.business_id = p_business_id
      AND b.warehouse_id = p_warehouse_id
      AND b.commodity_id = v_curr_comm_for_last;
  END IF;

  -- 11. Return posted transaction and its ledger entries
  SELECT COALESCE(
    pg_catalog.jsonb_agg(pg_catalog.to_jsonb(sle) ORDER BY sle.commodity_id ASC, sle.id ASC),
    '[]'::JSONB
  )
  INTO v_entries_json
  FROM public.stock_ledger_entries sle
  WHERE sle.business_id = p_business_id
    AND sle.transaction_id = v_tx_row.id;

  RETURN pg_catalog.jsonb_build_object(
    'idempotentReplay', FALSE,
    'transaction', pg_catalog.to_jsonb(v_tx_row),
    'entries', v_entries_json
  );
END;
$$;

REVOKE ALL ON FUNCTION public.post_stock_transaction(UUID, UUID, TEXT, DATE, TEXT, TEXT, TEXT, TEXT, JSONB) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.post_stock_transaction(UUID, UUID, TEXT, DATE, TEXT, TEXT, TEXT, TEXT, JSONB) FROM anon;
GRANT EXECUTE ON FUNCTION public.post_stock_transaction(UUID, UUID, TEXT, DATE, TEXT, TEXT, TEXT, TEXT, JSONB) TO authenticated;
