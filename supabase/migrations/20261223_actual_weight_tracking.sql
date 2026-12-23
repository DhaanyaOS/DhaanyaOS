-- Migration: Actual Weight Tracking Across Stock Ledger, Submissions & RPCs
-- Introduces estimated_weight_kg, actual_weight, actual_weight_unit, actual_weight_kg,
-- and effective_weight_kg = COALESCE(actual_weight_kg, estimated_weight_kg).
-- Historical ledger rows remain untouched (immutable): existing rows get
-- estimated_weight_kg = round(entered_quantity * conversion_factor_to_kg, 3),
-- actual_weight / actual_weight_unit / actual_weight_kg = NULL, and
-- quantity_kg (= effective_weight_kg) already equals their estimated_weight_kg.

-- ---------------------------------------------------------------------------
-- 1. Single Source of Truth Helper for Weight Conversion & Fallback Logic
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.compute_stock_weights(
  p_entered_quantity NUMERIC,
  p_entered_unit TEXT,
  p_bag_weight_kg NUMERIC,
  p_actual_weight NUMERIC DEFAULT NULL,
  p_actual_weight_unit TEXT DEFAULT NULL
)
RETURNS TABLE (
  conversion_factor_to_kg NUMERIC(11, 6),
  estimated_weight_kg NUMERIC(18, 3),
  actual_weight_kg NUMERIC(18, 3),
  effective_weight_kg NUMERIC(18, 3)
)
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $$
DECLARE
  v_unit TEXT := pg_catalog.upper(pg_catalog.btrim(COALESCE(p_entered_unit, '')));
  v_actual_unit TEXT := NULLIF(pg_catalog.upper(pg_catalog.btrim(COALESCE(p_actual_weight_unit, ''))), '');
  v_factor NUMERIC(11, 6);
  v_est_kg NUMERIC;
  v_act_kg NUMERIC;
BEGIN
  IF p_entered_quantity IS NULL
     OR p_entered_quantity <= 0
     OR p_entered_quantity > 1000000.000
     OR p_entered_quantity <> pg_catalog.round(p_entered_quantity, 3) THEN
    RAISE EXCEPTION 'entered_quantity must be > 0, <= 1,000,000, and have at most 3 decimal places.'
      USING ERRCODE = '22023';
  END IF;

  IF v_unit NOT IN ('KG', 'QUINTAL', 'METRIC_TONNE', 'BAG') THEN
    RAISE EXCEPTION 'Invalid entered_unit "%".', v_unit
      USING ERRCODE = '22023';
  END IF;

  IF v_unit = 'BAG' THEN
    IF p_bag_weight_kg IS NULL
       OR p_bag_weight_kg <= 0
       OR p_bag_weight_kg > 10000.000
       OR p_bag_weight_kg <> pg_catalog.round(p_bag_weight_kg, 3) THEN
      RAISE EXCEPTION 'bag_weight_kg must be > 0, <= 10,000 kg, and have at most 3 decimal places for BAG unit.'
        USING ERRCODE = '22023';
    END IF;
    v_factor := p_bag_weight_kg::NUMERIC(11, 6);
  ELSE
    IF p_bag_weight_kg IS NOT NULL THEN
      RAISE EXCEPTION 'bag_weight_kg must be NULL for non-BAG unit "%".', v_unit
        USING ERRCODE = '22023';
    END IF;
    v_factor := CASE v_unit
      WHEN 'KG' THEN 1.000000
      WHEN 'QUINTAL' THEN 100.000000
      WHEN 'METRIC_TONNE' THEN 1000.000000
    END;
  END IF;

  v_est_kg := pg_catalog.round(p_entered_quantity * v_factor, 3);
  IF v_est_kg <= 0 THEN
    RAISE EXCEPTION 'Estimated weight must be greater than zero.'
      USING ERRCODE = '22023';
  END IF;
  IF v_est_kg > 999999999999999.999 THEN
    RAISE EXCEPTION 'Estimated weight exceeds NUMERIC(18,3) precision.'
      USING ERRCODE = '22003';
  END IF;

  IF (p_actual_weight IS NULL) <> (v_actual_unit IS NULL) THEN
    RAISE EXCEPTION 'actual_weight and actual_weight_unit must both be provided or both be NULL.'
      USING ERRCODE = '22023';
  END IF;

  IF p_actual_weight IS NOT NULL THEN
    IF p_actual_weight <= 0
       OR p_actual_weight > 1000000.000
       OR p_actual_weight <> pg_catalog.round(p_actual_weight, 3) THEN
      RAISE EXCEPTION 'actual_weight must be > 0, <= 1,000,000, and have at most 3 decimal places.'
        USING ERRCODE = '22023';
    END IF;

    IF v_actual_unit NOT IN ('KG', 'QUINTAL', 'METRIC_TONNE') THEN
      RAISE EXCEPTION 'actual_weight_unit must be KG, QUINTAL, or METRIC_TONNE.'
        USING ERRCODE = '22023';
    END IF;

    v_act_kg := pg_catalog.round(
      p_actual_weight * CASE v_actual_unit
        WHEN 'KG' THEN 1::NUMERIC
        WHEN 'QUINTAL' THEN 100::NUMERIC
        WHEN 'METRIC_TONNE' THEN 1000::NUMERIC
      END,
      3
    );

    IF v_act_kg <= 0 THEN
      RAISE EXCEPTION 'Normalized actual weight must be greater than zero.'
        USING ERRCODE = '22023';
    END IF;
    IF v_act_kg > 999999999999999.999 THEN
      RAISE EXCEPTION 'Normalized actual weight exceeds NUMERIC(18,3) precision.'
        USING ERRCODE = '22003';
    END IF;
  ELSE
    v_act_kg := NULL;
  END IF;

  conversion_factor_to_kg := v_factor;
  estimated_weight_kg := v_est_kg::NUMERIC(18, 3);
  actual_weight_kg := CASE WHEN v_act_kg IS NULL THEN NULL ELSE v_act_kg::NUMERIC(18, 3) END;
  effective_weight_kg := COALESCE(actual_weight_kg, estimated_weight_kg);
  RETURN NEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.compute_stock_weights(NUMERIC, TEXT, NUMERIC, NUMERIC, TEXT)
  FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.compute_stock_weights(NUMERIC, TEXT, NUMERIC, NUMERIC, TEXT)
  TO authenticated;

-- ---------------------------------------------------------------------------
-- 2. Schema Changes: stock_ledger_entries (non-destructive, respects immutability)
-- ---------------------------------------------------------------------------
ALTER TABLE public.stock_ledger_entries
  DROP CONSTRAINT IF EXISTS chk_stock_ledger_normalized_kg;

ALTER TABLE public.stock_ledger_entries
  ADD COLUMN IF NOT EXISTS estimated_weight_kg NUMERIC(18, 3)
    GENERATED ALWAYS AS (pg_catalog.round(entered_quantity * conversion_factor_to_kg, 3)) STORED,
  ADD COLUMN IF NOT EXISTS actual_weight NUMERIC(12, 3),
  ADD COLUMN IF NOT EXISTS actual_weight_unit TEXT,
  ADD COLUMN IF NOT EXISTS actual_weight_kg NUMERIC(18, 3),
  ADD COLUMN IF NOT EXISTS effective_weight_kg NUMERIC(18, 3)
    GENERATED ALWAYS AS (quantity_kg) STORED;

ALTER TABLE public.stock_ledger_entries
  DROP CONSTRAINT IF EXISTS chk_stock_ledger_actual_weight_pair,
  DROP CONSTRAINT IF EXISTS chk_stock_ledger_actual_weight_positive,
  DROP CONSTRAINT IF EXISTS chk_stock_ledger_actual_weight_unit,
  DROP CONSTRAINT IF EXISTS chk_stock_ledger_actual_weight_kg;

ALTER TABLE public.stock_ledger_entries
  ADD CONSTRAINT chk_stock_ledger_actual_weight_pair
    CHECK (
      (actual_weight IS NULL AND actual_weight_unit IS NULL AND actual_weight_kg IS NULL)
      OR (actual_weight IS NOT NULL AND actual_weight_unit IS NOT NULL AND actual_weight_kg IS NOT NULL)
    ),
  ADD CONSTRAINT chk_stock_ledger_actual_weight_positive
    CHECK (
      actual_weight IS NULL
      OR (actual_weight > 0 AND actual_weight <= 1000000.000 AND actual_weight = pg_catalog.round(actual_weight, 3))
    ),
  ADD CONSTRAINT chk_stock_ledger_actual_weight_unit
    CHECK (actual_weight_unit IS NULL OR actual_weight_unit IN ('KG', 'QUINTAL', 'METRIC_TONNE')),
  ADD CONSTRAINT chk_stock_ledger_actual_weight_kg
    CHECK (
      actual_weight_kg IS NULL
      OR (
        actual_weight_kg > 0
        AND actual_weight_kg = pg_catalog.round(
          actual_weight * CASE actual_weight_unit
            WHEN 'KG' THEN 1::NUMERIC
            WHEN 'QUINTAL' THEN 100::NUMERIC
            WHEN 'METRIC_TONNE' THEN 1000::NUMERIC
          END,
          3
        )
      )
    ),
  ADD CONSTRAINT chk_stock_ledger_normalized_kg
    CHECK (
      quantity_kg > 0
      AND quantity_kg = COALESCE(actual_weight_kg, pg_catalog.round(entered_quantity * conversion_factor_to_kg, 3))
    );

CREATE INDEX IF NOT EXISTS idx_stock_ledger_entries_actual_weight_present
  ON public.stock_ledger_entries (business_id, warehouse_id, created_at DESC)
  WHERE actual_weight_kg IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 3. Schema Changes: stock_transaction_submission_items
-- ---------------------------------------------------------------------------
ALTER TABLE public.stock_transaction_submission_items
  ADD COLUMN IF NOT EXISTS actual_weight NUMERIC(12, 3),
  ADD COLUMN IF NOT EXISTS actual_weight_unit TEXT,
  ADD COLUMN IF NOT EXISTS estimated_weight_kg NUMERIC(18, 3)
    GENERATED ALWAYS AS (
      pg_catalog.round(
        entered_quantity * CASE entered_unit
          WHEN 'KG' THEN 1::NUMERIC
          WHEN 'QUINTAL' THEN 100::NUMERIC
          WHEN 'METRIC_TONNE' THEN 1000::NUMERIC
          WHEN 'BAG' THEN bag_weight_kg
        END,
        3
      )
    ) STORED,
  ADD COLUMN IF NOT EXISTS actual_weight_kg NUMERIC(18, 3)
    GENERATED ALWAYS AS (
      CASE
        WHEN actual_weight IS NULL OR actual_weight_unit IS NULL THEN NULL
        ELSE pg_catalog.round(
          actual_weight * CASE actual_weight_unit
            WHEN 'KG' THEN 1::NUMERIC
            WHEN 'QUINTAL' THEN 100::NUMERIC
            WHEN 'METRIC_TONNE' THEN 1000::NUMERIC
          END,
          3
        )
      END
    ) STORED,
  ADD COLUMN IF NOT EXISTS effective_weight_kg NUMERIC(18, 3)
    GENERATED ALWAYS AS (
      COALESCE(
        CASE
          WHEN actual_weight IS NULL OR actual_weight_unit IS NULL THEN NULL
          ELSE pg_catalog.round(
            actual_weight * CASE actual_weight_unit
              WHEN 'KG' THEN 1::NUMERIC
              WHEN 'QUINTAL' THEN 100::NUMERIC
              WHEN 'METRIC_TONNE' THEN 1000::NUMERIC
            END,
            3
          )
        END,
        pg_catalog.round(
          entered_quantity * CASE entered_unit
            WHEN 'KG' THEN 1::NUMERIC
            WHEN 'QUINTAL' THEN 100::NUMERIC
            WHEN 'METRIC_TONNE' THEN 1000::NUMERIC
            WHEN 'BAG' THEN bag_weight_kg
          END,
          3
        )
      )
    ) STORED;

ALTER TABLE public.stock_transaction_submission_items
  DROP CONSTRAINT IF EXISTS chk_stock_sub_item_actual_weight_pair,
  DROP CONSTRAINT IF EXISTS chk_stock_sub_item_actual_weight_positive,
  DROP CONSTRAINT IF EXISTS chk_stock_sub_item_actual_weight_unit;

ALTER TABLE public.stock_transaction_submission_items
  ADD CONSTRAINT chk_stock_sub_item_actual_weight_pair
    CHECK ((actual_weight IS NULL AND actual_weight_unit IS NULL) OR (actual_weight IS NOT NULL AND actual_weight_unit IS NOT NULL)),
  ADD CONSTRAINT chk_stock_sub_item_actual_weight_positive
    CHECK (
      actual_weight IS NULL
      OR (actual_weight > 0 AND actual_weight <= 1000000.000 AND actual_weight = pg_catalog.round(actual_weight, 3))
    ),
  ADD CONSTRAINT chk_stock_sub_item_actual_weight_unit
    CHECK (actual_weight_unit IS NULL OR actual_weight_unit IN ('KG', 'QUINTAL', 'METRIC_TONNE'));

-- ---------------------------------------------------------------------------
-- 4. Update public.post_stock_transaction to persist Actual Weight & post Effective Weight
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.post_stock_transaction(
  p_business_id UUID,
  p_warehouse_id UUID,
  p_transaction_type TEXT,
  p_transaction_date DATE,
  p_reference_number TEXT DEFAULT NULL,
  p_notes TEXT DEFAULT NULL,
  p_idempotency_key TEXT DEFAULT NULL,
  p_request_payload_hash TEXT DEFAULT NULL,
  p_items JSONB DEFAULT '[]'::JSONB,
  p_vehicle_number TEXT DEFAULT NULL,
  p_sender_name TEXT DEFAULT NULL,
  p_sender_city TEXT DEFAULT NULL,
  p_receiver_name TEXT DEFAULT NULL,
  p_receiver_city TEXT DEFAULT NULL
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
  v_vehicle_number TEXT;
  v_sender_name TEXT;
  v_sender_city TEXT;
  v_receiver_name TEXT;
  v_receiver_city TEXT;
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
  v_actual_weight_text TEXT;
  v_actual_weight_num NUMERIC;
  v_actual_weight NUMERIC(12, 3);
  v_actual_weight_unit TEXT;
  v_weights RECORD;
  v_price_text TEXT;
  v_price_num NUMERIC;
  v_price_per_unit NUMERIC(18, 4);
  v_price_unit TEXT;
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
  v_vehicle_number := NULLIF(pg_catalog.btrim(p_vehicle_number), '');
  v_sender_name := NULLIF(pg_catalog.btrim(p_sender_name), '');
  v_sender_city := NULLIF(pg_catalog.btrim(p_sender_city), '');
  v_receiver_name := NULLIF(pg_catalog.btrim(p_receiver_name), '');
  v_receiver_city := NULLIF(pg_catalog.btrim(p_receiver_city), '');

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

  -- 6. Parse, validate, and normalize all line items (strictly NUMERIC via compute_stock_weights)
  DROP TABLE IF EXISTS pg_temp.tmp_post_stock_lines;
  CREATE TEMP TABLE tmp_post_stock_lines (
    line_index INTEGER NOT NULL,
    commodity_id UUID NOT NULL,
    entered_quantity NUMERIC(12, 3) NOT NULL,
    entered_unit TEXT NOT NULL,
    bag_weight_kg NUMERIC(8, 3),
    actual_weight NUMERIC(12, 3),
    actual_weight_unit TEXT,
    actual_weight_kg NUMERIC(18, 3),
    price_per_unit NUMERIC(18, 4),
    price_unit TEXT,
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

    -- entered_quantity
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

    -- bag_weight_kg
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
    ELSE
      IF (v_item.obj->'bag_weight_kg') IS NOT NULL
         AND pg_catalog.jsonb_typeof(v_item.obj->'bag_weight_kg') <> 'null' THEN
        RAISE EXCEPTION 'bag_weight_kg must be NULL for non-BAG unit "%" at line %.', v_unit, v_item.ord
          USING ERRCODE = '22023';
      END IF;
      v_bag_weight := NULL;
    END IF;

    -- Optional actual_weight and actual_weight_unit
    v_actual_weight_text := NULLIF(pg_catalog.btrim(v_item.obj->>'actual_weight'), '');
    v_actual_weight_unit := NULLIF(pg_catalog.upper(pg_catalog.btrim(v_item.obj->>'actual_weight_unit')), '');
    IF (v_actual_weight_text IS NULL) <> (v_actual_weight_unit IS NULL) THEN
      RAISE EXCEPTION 'actual_weight and actual_weight_unit must both be provided or both be NULL at line %.', v_item.ord
        USING ERRCODE = '22023';
    END IF;
    IF v_actual_weight_text IS NULL THEN
      IF (v_item.obj->'actual_weight') IS NOT NULL
         AND pg_catalog.jsonb_typeof(v_item.obj->'actual_weight') <> 'null' THEN
        RAISE EXCEPTION 'actual_weight at line % must be a positive decimal with at most 3 decimal places.', v_item.ord
          USING ERRCODE = '22023';
      END IF;
      v_actual_weight := NULL;
      v_actual_weight_unit := NULL;
    ELSE
      IF pg_catalog.jsonb_typeof(v_item.obj->'actual_weight') NOT IN ('number', 'string')
         OR v_actual_weight_text !~ '^[0-9]+(\.[0-9]{1,3})?$' THEN
        RAISE EXCEPTION 'actual_weight at line % must be a positive decimal with at most 3 decimal places.', v_item.ord
          USING ERRCODE = '22023';
      END IF;
      v_actual_weight_num := v_actual_weight_text::NUMERIC;
      IF v_actual_weight_num <= 0 OR v_actual_weight_num > 1000000.000 THEN
        RAISE EXCEPTION 'actual_weight at line % must be > 0 and <= 1,000,000.', v_item.ord
          USING ERRCODE = '22023';
      END IF;
      v_actual_weight := v_actual_weight_num::NUMERIC(12, 3);
    END IF;

    -- Optional price_per_unit and price_unit
    v_price_text := NULLIF(pg_catalog.btrim(v_item.obj->>'price_per_unit'), '');
    v_price_unit := NULLIF(pg_catalog.upper(pg_catalog.btrim(v_item.obj->>'price_unit')), '');
    IF (v_price_text IS NULL) <> (v_price_unit IS NULL) THEN
      RAISE EXCEPTION 'price_per_unit and price_unit must both be provided or both be NULL at line %.', v_item.ord
        USING ERRCODE = '22023';
    END IF;
    IF v_price_text IS NULL THEN
      IF (v_item.obj->'price_per_unit') IS NOT NULL
         AND pg_catalog.jsonb_typeof(v_item.obj->'price_per_unit') <> 'null' THEN
        RAISE EXCEPTION 'price_per_unit must be a positive decimal with at most 4 decimal places at line %.', v_item.ord
          USING ERRCODE = '22023';
      END IF;
      v_price_per_unit := NULL;
      v_price_unit := NULL;
    ELSE
      IF pg_catalog.jsonb_typeof(v_item.obj->'price_per_unit') NOT IN ('number', 'string')
         OR v_price_text !~ '^[0-9]+(\.[0-9]{1,4})?$' THEN
        RAISE EXCEPTION 'price_per_unit must be a positive decimal with at most 4 decimal places at line %.', v_item.ord
          USING ERRCODE = '22023';
      END IF;
      IF v_price_unit NOT IN ('KG', 'QUINTAL', 'METRIC_TONNE', 'BAG') THEN
        RAISE EXCEPTION 'Invalid price_unit at line %.', v_item.ord
          USING ERRCODE = '22023';
      END IF;
      v_price_num := v_price_text::NUMERIC;
      IF v_price_num <= 0 OR v_price_num > 99999999999999.9999 THEN
        RAISE EXCEPTION 'price_per_unit must fit NUMERIC(18,4) and be greater than zero at line %.', v_item.ord
          USING ERRCODE = '22023';
      END IF;
      v_price_per_unit := v_price_num::NUMERIC(18, 4);
    END IF;

    -- Single source of truth for Estimated Weight, Actual Weight, and Effective Weight
    SELECT *
    INTO v_weights
    FROM public.compute_stock_weights(
      v_entered_qty,
      v_unit,
      v_bag_weight,
      v_actual_weight,
      v_actual_weight_unit
    );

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
      actual_weight,
      actual_weight_unit,
      actual_weight_kg,
      price_per_unit,
      price_unit,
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
      v_actual_weight,
      v_actual_weight_unit,
      v_weights.actual_weight_kg,
      v_price_per_unit,
      v_price_unit,
      v_weights.conversion_factor_to_kg,
      v_weights.effective_weight_kg,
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
      p_warehouse_id,
      v_doc_number,
      v_tx_type,
      'POSTED',
      p_transaction_date,
      v_ref_number,
      v_notes,
      v_vehicle_number,
      v_sender_name,
      v_sender_city,
      v_receiver_name,
      v_receiver_city,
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
      v_tx_row.id,
      p_warehouse_id,
      v_line_rec.commodity_id,
      v_tx_type,
      v_direction,
      v_line_rec.entered_quantity,
      v_line_rec.entered_unit,
      v_line_rec.bag_weight_kg,
      v_line_rec.actual_weight,
      v_line_rec.actual_weight_unit,
      v_line_rec.actual_weight_kg,
      v_line_rec.price_per_unit,
      v_line_rec.price_unit,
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

-- ---------------------------------------------------------------------------
-- 5. Update public.submit_stock_transaction to accept & persist Actual Weight
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.submit_stock_transaction(
  p_business_id UUID,
  p_warehouse_id UUID,
  p_transaction_type TEXT,
  p_transaction_date DATE,
  p_idempotency_key TEXT,
  p_items JSONB,
  p_request_payload_hash TEXT DEFAULT NULL,
  p_reference_number TEXT DEFAULT NULL,
  p_notes TEXT DEFAULT NULL,
  p_vehicle_number TEXT DEFAULT NULL,
  p_sender_name TEXT DEFAULT NULL,
  p_sender_city TEXT DEFAULT NULL,
  p_receiver_name TEXT DEFAULT NULL,
  p_receiver_city TEXT DEFAULT NULL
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
  v_vehicle_number TEXT;
  v_sender_name TEXT;
  v_sender_city TEXT;
  v_receiver_name TEXT;
  v_receiver_city TEXT;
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
  v_actual_weight_text TEXT;
  v_actual_weight_num NUMERIC;
  v_actual_weight NUMERIC(12, 3);
  v_actual_weight_unit TEXT;
  v_price_text TEXT;
  v_price_num NUMERIC;
  v_price_per_unit NUMERIC(18, 4);
  v_price_unit TEXT;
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
  v_vehicle_number := NULLIF(pg_catalog.btrim(p_vehicle_number), '');
  v_sender_name := NULLIF(pg_catalog.btrim(p_sender_name), '');
  v_sender_city := NULLIF(pg_catalog.btrim(p_sender_city), '');
  v_receiver_name := NULLIF(pg_catalog.btrim(p_receiver_name), '');
  v_receiver_city := NULLIF(pg_catalog.btrim(p_receiver_city), '');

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

    v_actual_weight_text := NULLIF(pg_catalog.btrim(v_item.item->>'actual_weight'), '');
    v_actual_weight_unit := NULLIF(pg_catalog.upper(pg_catalog.btrim(v_item.item->>'actual_weight_unit')), '');
    IF (v_actual_weight_text IS NULL) <> (v_actual_weight_unit IS NULL) THEN
      RAISE EXCEPTION 'actual_weight and actual_weight_unit must both be provided or both be NULL at line %.', v_item.line_order
        USING ERRCODE = '22023';
    END IF;
    IF v_actual_weight_text IS NULL THEN
      IF (v_item.item->'actual_weight') IS NOT NULL
         AND pg_catalog.jsonb_typeof(v_item.item->'actual_weight') <> 'null' THEN
        RAISE EXCEPTION 'actual_weight must be a positive decimal with at most 3 decimal places at line %.', v_item.line_order
          USING ERRCODE = '22023';
      END IF;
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
        RAISE EXCEPTION 'actual_weight must be greater than zero and at most 1,000,000 at line %.', v_item.line_order
          USING ERRCODE = '22023';
      END IF;
      v_actual_weight := v_actual_weight_num::NUMERIC(12, 3);
    END IF;

    PERFORM public.compute_stock_weights(
      v_quantity,
      v_unit,
      v_bag_weight,
      v_actual_weight,
      v_actual_weight_unit
    );

    v_price_text := NULLIF(pg_catalog.btrim(v_item.item->>'price_per_unit'), '');
    v_price_unit := NULLIF(pg_catalog.upper(pg_catalog.btrim(v_item.item->>'price_unit')), '');
    IF (v_price_text IS NULL) <> (v_price_unit IS NULL) THEN
      RAISE EXCEPTION 'price_per_unit and price_unit must both be provided or both be NULL at line %.', v_item.line_order
        USING ERRCODE = '22023';
    END IF;
    IF v_price_text IS NULL THEN
      IF (v_item.item->'price_per_unit') IS NOT NULL
         AND pg_catalog.jsonb_typeof(v_item.item->'price_per_unit') <> 'null' THEN
        RAISE EXCEPTION 'price_per_unit must be a positive decimal with at most 4 decimal places at line %.', v_item.line_order
          USING ERRCODE = '22023';
      END IF;
      v_price_per_unit := NULL;
      v_price_unit := NULL;
    ELSE
      IF pg_catalog.jsonb_typeof(v_item.item->'price_per_unit') NOT IN ('number', 'string')
         OR v_price_text !~ '^[0-9]+(\.[0-9]{1,4})?$' THEN
        RAISE EXCEPTION 'price_per_unit must be a positive decimal with at most 4 decimal places at line %.', v_item.line_order
          USING ERRCODE = '22023';
      END IF;
      IF v_price_unit NOT IN ('KG', 'QUINTAL', 'METRIC_TONNE', 'BAG') THEN
        RAISE EXCEPTION 'Invalid price_unit at line %.', v_item.line_order
          USING ERRCODE = '22023';
      END IF;
      v_price_num := v_price_text::NUMERIC;
      IF v_price_num <= 0 OR v_price_num > 99999999999999.9999 THEN
        RAISE EXCEPTION 'price_per_unit must fit NUMERIC(18,4) and be greater than zero at line %.', v_item.line_order
          USING ERRCODE = '22023';
      END IF;
      v_price_per_unit := v_price_num::NUMERIC(18, 4);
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
      line_order, commodity_id, entered_quantity, entered_unit, bag_weight_kg,
      actual_weight, actual_weight_unit,
      price_per_unit, price_unit, source_unregistered_submission_id
    )
    VALUES (
      v_item.line_order, v_commodity_id, v_quantity, v_unit, v_bag_weight,
      v_actual_weight, v_actual_weight_unit,
      v_price_per_unit, v_price_unit, v_source_id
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
      ) || pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object(
        'price_per_unit', l.price_per_unit,
        'price_unit', l.price_unit,
        'actual_weight', l.actual_weight,
        'actual_weight_unit', l.actual_weight_unit
      ))
      ORDER BY l.line_order
    )
  ) || pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object(
    'vehicle_number', v_vehicle_number,
    'sender_name', v_sender_name,
    'sender_city', v_sender_city,
    'receiver_name', v_receiver_name,
    'receiver_city', v_receiver_city
  ))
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
    reference_number, notes, vehicle_number, sender_name, sender_city,
    receiver_name, receiver_city, idempotency_key, request_payload_hash, submitted_by
  )
  VALUES (
    p_business_id, p_warehouse_id, v_tx_type, 'PENDING_APPROVAL', p_transaction_date,
    v_reference_number, v_notes, v_vehicle_number, v_sender_name, v_sender_city,
    v_receiver_name, v_receiver_city, v_idempotency_key, v_payload_hash, v_actor_id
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
    entered_quantity, entered_unit, bag_weight_kg,
    actual_weight, actual_weight_unit,
    price_per_unit, price_unit,
    source_unregistered_submission_id
  )
  SELECT
    p_business_id, v_submission.id, p_warehouse_id, l.commodity_id, l.line_order,
    l.entered_quantity, l.entered_unit, l.bag_weight_kg,
    l.actual_weight, l.actual_weight_unit,
    l.price_per_unit, l.price_unit,
    l.source_unregistered_submission_id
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

-- ---------------------------------------------------------------------------
-- 6. Update public.edit_stock_transaction_submission to accept & persist Actual Weight
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.edit_stock_transaction_submission(
  p_submission_id UUID,
  p_expected_updated_at TIMESTAMPTZ,
  p_transaction_date DATE,
  p_items JSONB,
  p_request_payload_hash TEXT DEFAULT NULL,
  p_reference_number TEXT DEFAULT NULL,
  p_notes TEXT DEFAULT NULL,
  p_vehicle_number TEXT DEFAULT NULL,
  p_sender_name TEXT DEFAULT NULL,
  p_sender_city TEXT DEFAULT NULL,
  p_receiver_name TEXT DEFAULT NULL,
  p_receiver_city TEXT DEFAULT NULL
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
  v_vehicle_number TEXT;
  v_sender_name TEXT;
  v_sender_city TEXT;
  v_receiver_name TEXT;
  v_receiver_city TEXT;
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
  v_actual_weight_text TEXT;
  v_actual_weight_num NUMERIC;
  v_actual_weight NUMERIC(12, 3);
  v_actual_weight_unit TEXT;
  v_price_text TEXT;
  v_price_num NUMERIC;
  v_price_per_unit NUMERIC(18, 4);
  v_price_unit TEXT;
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
  v_vehicle_number := NULLIF(pg_catalog.btrim(p_vehicle_number), '');
  v_sender_name := NULLIF(pg_catalog.btrim(p_sender_name), '');
  v_sender_city := NULLIF(pg_catalog.btrim(p_sender_city), '');
  v_receiver_name := NULLIF(pg_catalog.btrim(p_receiver_name), '');
  v_receiver_city := NULLIF(pg_catalog.btrim(p_receiver_city), '');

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

    v_actual_weight_text := NULLIF(pg_catalog.btrim(v_item.item->>'actual_weight'), '');
    v_actual_weight_unit := NULLIF(pg_catalog.upper(pg_catalog.btrim(v_item.item->>'actual_weight_unit')), '');
    IF (v_actual_weight_text IS NULL) <> (v_actual_weight_unit IS NULL) THEN
      RAISE EXCEPTION 'actual_weight and actual_weight_unit must both be provided or both be NULL at line %.', v_item.line_order
        USING ERRCODE = '22023';
    END IF;
    IF v_actual_weight_text IS NULL THEN
      IF (v_item.item->'actual_weight') IS NOT NULL
         AND pg_catalog.jsonb_typeof(v_item.item->'actual_weight') <> 'null' THEN
        RAISE EXCEPTION 'actual_weight must be a positive decimal with at most 3 decimal places at line %.', v_item.line_order
          USING ERRCODE = '22023';
      END IF;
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
        RAISE EXCEPTION 'actual_weight must be greater than zero and at most 1,000,000 at line %.', v_item.line_order
          USING ERRCODE = '22023';
      END IF;
      v_actual_weight := v_actual_weight_num::NUMERIC(12, 3);
    END IF;

    PERFORM public.compute_stock_weights(
      v_quantity,
      v_unit,
      v_bag_weight,
      v_actual_weight,
      v_actual_weight_unit
    );

    v_price_text := NULLIF(pg_catalog.btrim(v_item.item->>'price_per_unit'), '');
    v_price_unit := NULLIF(pg_catalog.upper(pg_catalog.btrim(v_item.item->>'price_unit')), '');
    IF (v_price_text IS NULL) <> (v_price_unit IS NULL) THEN
      RAISE EXCEPTION 'price_per_unit and price_unit must both be provided or both be NULL at line %.', v_item.line_order
        USING ERRCODE = '22023';
    END IF;
    IF v_price_text IS NULL THEN
      IF (v_item.item->'price_per_unit') IS NOT NULL
         AND pg_catalog.jsonb_typeof(v_item.item->'price_per_unit') <> 'null' THEN
        RAISE EXCEPTION 'price_per_unit must be a positive decimal with at most 4 decimal places at line %.', v_item.line_order
          USING ERRCODE = '22023';
      END IF;
      v_price_per_unit := NULL;
      v_price_unit := NULL;
    ELSE
      IF pg_catalog.jsonb_typeof(v_item.item->'price_per_unit') NOT IN ('number', 'string')
         OR v_price_text !~ '^[0-9]+(\.[0-9]{1,4})?$' THEN
        RAISE EXCEPTION 'price_per_unit must be a positive decimal with at most 4 decimal places at line %.', v_item.line_order
          USING ERRCODE = '22023';
      END IF;
      IF v_price_unit NOT IN ('KG', 'QUINTAL', 'METRIC_TONNE', 'BAG') THEN
        RAISE EXCEPTION 'Invalid price_unit at line %.', v_item.line_order
          USING ERRCODE = '22023';
      END IF;
      v_price_num := v_price_text::NUMERIC;
      IF v_price_num <= 0 OR v_price_num > 99999999999999.9999 THEN
        RAISE EXCEPTION 'price_per_unit must fit NUMERIC(18,4) and be greater than zero at line %.', v_item.line_order
          USING ERRCODE = '22023';
      END IF;
      v_price_per_unit := v_price_num::NUMERIC(18, 4);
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
      line_order, commodity_id, entered_quantity, entered_unit, bag_weight_kg,
      actual_weight, actual_weight_unit,
      price_per_unit, price_unit, source_unregistered_submission_id
    )
    VALUES (
      v_item.line_order, v_commodity_id, v_quantity, v_unit, v_bag_weight,
      v_actual_weight, v_actual_weight_unit,
      v_price_per_unit, v_price_unit, v_source_id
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
      ) || pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object(
        'price_per_unit', l.price_per_unit,
        'price_unit', l.price_unit,
        'actual_weight', l.actual_weight,
        'actual_weight_unit', l.actual_weight_unit
      )) ORDER BY l.line_order
    )
  ) || pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object(
    'vehicle_number', v_vehicle_number,
    'sender_name', v_sender_name,
    'sender_city', v_sender_city,
    'receiver_name', v_receiver_name,
    'receiver_city', v_receiver_city
  ))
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
    entered_quantity, entered_unit, bag_weight_kg,
    actual_weight, actual_weight_unit,
    price_per_unit, price_unit,
    source_unregistered_submission_id
  )
  SELECT
    v_submission.business_id, v_submission.id, v_submission.warehouse_id, l.commodity_id, l.line_order,
    l.entered_quantity, l.entered_unit, l.bag_weight_kg,
    l.actual_weight, l.actual_weight_unit,
    l.price_per_unit, l.price_unit,
    l.source_unregistered_submission_id
  FROM pg_temp.tmp_edit_stock_lines l
  ORDER BY l.line_order;

  UPDATE public.stock_transaction_submissions s
  SET
    transaction_date = p_transaction_date,
    reference_number = v_reference_number,
    notes = v_notes,
    vehicle_number = v_vehicle_number,
    sender_name = v_sender_name,
    sender_city = v_sender_city,
    receiver_name = v_receiver_name,
    receiver_city = v_receiver_city,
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

-- ---------------------------------------------------------------------------
-- 7. Update public.approve_stock_transaction_submission to support Actual Weight overrides & posting
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.approve_stock_transaction_submission(
  p_submission_id UUID,
  p_price_overrides JSONB DEFAULT NULL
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
    'submission-approval:' || v_submission.id::TEXT,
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

-- ---------------------------------------------------------------------------
-- 8. Update public.get_warehouse_stock_history to return Estimated/Actual/Effective Weights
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
