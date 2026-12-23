-- ============================================================================
-- DhaanyaOS Stock Ledger — Actual Weight Tracking Verification Script
-- ============================================================================
-- Non-destructive verification script (wrapped in BEGIN ... ROLLBACK).
-- Run after applying supabase/migrations/20261223_actual_weight_tracking.sql.
-- ============================================================================

BEGIN;

DO $$
DECLARE
  v_owner_id UUID := '11111111-1111-4111-8111-111111111111';
  v_emp_id UUID := '22222222-2222-4222-8222-222222222222';
  v_biz_id UUID := gen_random_uuid();
  v_wh_id UUID := gen_random_uuid();
  v_comm_id UUID := gen_random_uuid();
  v_today_ist DATE := (pg_catalog.now() AT TIME ZONE 'Asia/Kolkata')::DATE;
  v_res JSONB;
  v_sub_id UUID;
  v_sub_item_id UUID;
  v_sub_updated_at TIMESTAMPTZ;
  v_entry public.stock_ledger_entries;
  v_bal NUMERIC(20, 3);
BEGIN
  -- 0. Verify compute_stock_weights conversion and fallback rules directly
  ASSERT (
    SELECT effective_weight_kg = 1250.000 AND actual_weight_kg IS NULL
    FROM public.compute_stock_weights(25, 'BAG', 50, NULL, NULL)
  ), 'compute_stock_weights should fall back to Estimated Weight when Actual Weight is NULL';

  ASSERT (
    SELECT estimated_weight_kg = 1250.000 AND actual_weight_kg = 1234.500 AND effective_weight_kg = 1234.500
    FROM public.compute_stock_weights(25, 'BAG', 50, 1234.5, 'KG')
  ), 'compute_stock_weights KG actual weight failed';

  ASSERT (
    SELECT estimated_weight_kg = 1250.000 AND actual_weight_kg = 985.000 AND effective_weight_kg = 985.000
    FROM public.compute_stock_weights(25, 'BAG', 50, 9.85, 'QUINTAL')
  ), 'compute_stock_weights QUINTAL actual weight failed';

  ASSERT (
    SELECT estimated_weight_kg = 2000.000 AND actual_weight_kg = 1945.000 AND effective_weight_kg = 1945.000
    FROM public.compute_stock_weights(40, 'BAG', 50, 1.945, 'METRIC_TONNE')
  ), 'compute_stock_weights METRIC_TONNE actual weight failed';

  -- Fixtures
  INSERT INTO auth.users (id, email)
  VALUES
    (v_owner_id, 'owner-awt@test.local'),
    (v_emp_id, 'emp-awt@test.local')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.businesses (id, name, created_by)
  VALUES (v_biz_id, 'ActualWeightTestBiz', v_owner_id);

  INSERT INTO public.business_memberships (business_id, user_id, role, status)
  VALUES
    (v_biz_id, v_owner_id, 'OWNER', 'ACTIVE'),
    (v_biz_id, v_emp_id, 'EMPLOYEE', 'ACTIVE');

  INSERT INTO public.warehouses (id, business_id, warehouse_code, name, status)
  VALUES (v_wh_id, v_biz_id, 'WH-AWT', 'AWT Warehouse', 'ACTIVE');

  INSERT INTO public.warehouse_assignments (business_id, warehouse_id, user_id, status)
  VALUES (v_biz_id, v_wh_id, v_emp_id, 'ACTIVE');

  INSERT INTO public.business_commodities (id, business_id, name, is_active)
  VALUES (v_comm_id, v_biz_id, 'Soyabean', TRUE);

  INSERT INTO public.warehouse_commodities (business_id, warehouse_id, commodity_id)
  VALUES (v_biz_id, v_wh_id, v_comm_id);

  -- Switch to OWNER context
  PERFORM pg_catalog.set_config('request.jwt.claims', jsonb_build_object('sub', v_owner_id::TEXT, 'role', 'authenticated')::TEXT, TRUE);
  EXECUTE 'SET LOCAL ROLE authenticated';

  -- 1. Direct entry with Estimated Weight only (no Actual Weight -> NULL preserved)
  v_res := public.post_stock_transaction(
    v_biz_id, v_wh_id, 'INWARD', v_today_ist, NULL, NULL,
    'awt-est-only', repeat('1', 64),
    jsonb_build_array(jsonb_build_object('commodity_id', v_comm_id, 'entered_quantity', '20', 'entered_unit', 'BAG', 'bag_weight_kg', '50'))
  );

  SELECT * INTO v_entry FROM public.stock_ledger_entries
  WHERE transaction_id = (v_res->'transaction'->>'id')::UUID LIMIT 1;

  ASSERT v_entry.estimated_weight_kg = 1000.000, 'Estimated-only estimated_weight_kg mismatch';
  ASSERT v_entry.actual_weight IS NULL AND v_entry.actual_weight_unit IS NULL AND v_entry.actual_weight_kg IS NULL, 'Missing actual weight must remain NULL';
  ASSERT v_entry.effective_weight_kg = 1000.000 AND v_entry.quantity_kg = 1000.000, 'Estimated-only effective_weight_kg mismatch';

  -- 2. Direct entry with Actual Weight in METRIC_TONNE (40 BAG * 50 kg = 2000 estimated, actual 1.945 TONNE = 1945 effective)
  v_res := public.post_stock_transaction(
    v_biz_id, v_wh_id, 'INWARD', v_today_ist, NULL, NULL,
    'awt-tonne', repeat('2', 64),
    jsonb_build_array(jsonb_build_object(
      'commodity_id', v_comm_id, 'entered_quantity', '40', 'entered_unit', 'BAG', 'bag_weight_kg', '50',
      'actual_weight', '1.945', 'actual_weight_unit', 'METRIC_TONNE'
    ))
  );

  SELECT available_quantity_kg INTO v_bal FROM public.warehouse_commodity_balances
  WHERE business_id = v_biz_id AND warehouse_id = v_wh_id AND commodity_id = v_comm_id;
  ASSERT v_bal = 2945.000, 'Balance should equal 1000 + 1945 = 2945 kg';

  -- 3. Reject invalid Actual Weight units (BAG) and unpaired/negative inputs
  BEGIN
    PERFORM public.post_stock_transaction(
      v_biz_id, v_wh_id, 'INWARD', v_today_ist, NULL, NULL,
      'awt-invalid-unit', repeat('3', 64),
      jsonb_build_array(jsonb_build_object(
        'commodity_id', v_comm_id, 'entered_quantity', '10', 'entered_unit', 'KG',
        'actual_weight', '10', 'actual_weight_unit', 'BAG'
      ))
    );
    RAISE EXCEPTION 'Expected BAG actual_weight_unit to fail';
  EXCEPTION WHEN SQLSTATE '22023' THEN NULL;
  END;

  BEGIN
    PERFORM public.post_stock_transaction(
      v_biz_id, v_wh_id, 'INWARD', v_today_ist, NULL, NULL,
      'awt-neg', repeat('4', 64),
      jsonb_build_array(jsonb_build_object(
        'commodity_id', v_comm_id, 'entered_quantity', '10', 'entered_unit', 'KG',
        'actual_weight', '-5', 'actual_weight_unit', 'KG'
      ))
    );
    RAISE EXCEPTION 'Expected negative actual_weight to fail';
  EXCEPTION WHEN SQLSTATE '22023' THEN NULL;
  END;

  -- 4. Employee submission -> edit -> owner Actual Weight override on approve -> atomic ledger & balance
  PERFORM pg_catalog.set_config('request.jwt.claims', jsonb_build_object('sub', v_emp_id::TEXT, 'role', 'authenticated')::TEXT, TRUE);
  v_res := public.submit_stock_transaction(
    v_biz_id, v_wh_id, 'OUTWARD', v_today_ist, 'awt-emp-out',
    jsonb_build_array(jsonb_build_object(
      'commodity_id', v_comm_id, 'entered_quantity', '10', 'entered_unit', 'BAG', 'bag_weight_kg', '50',
      'actual_weight', '5.10', 'actual_weight_unit', 'QUINTAL'
    ))
  );
  v_sub_id := (v_res->'submission'->>'id')::UUID;
  v_sub_updated_at := (v_res->'submission'->>'updated_at')::TIMESTAMPTZ;
  v_sub_item_id := (v_res->'items'->0->>'id')::UUID;

  -- Edit to QUINTAL 4.95
  v_res := public.edit_stock_transaction_submission(
    v_sub_id, v_sub_updated_at, v_today_ist,
    jsonb_build_array(jsonb_build_object(
      'commodity_id', v_comm_id, 'entered_quantity', '10', 'entered_unit', 'BAG', 'bag_weight_kg', '50',
      'actual_weight', '4.95', 'actual_weight_unit', 'QUINTAL'
    ))
  );
  v_sub_item_id := (v_res->'items'->0->>'id')::UUID;

  -- Switch to OWNER and override Actual Weight to 490 KG during approval
  PERFORM pg_catalog.set_config('request.jwt.claims', jsonb_build_object('sub', v_owner_id::TEXT, 'role', 'authenticated')::TEXT, TRUE);
  v_res := public.approve_stock_transaction_submission(
    v_sub_id,
    jsonb_build_array(jsonb_build_object(
      'submission_item_id', v_sub_item_id,
      'price_per_unit', NULL,
      'price_unit', NULL,
      'actual_weight', '490',
      'actual_weight_unit', 'KG'
    ))
  );

  SELECT available_quantity_kg INTO v_bal FROM public.warehouse_commodity_balances
  WHERE business_id = v_biz_id AND warehouse_id = v_wh_id AND commodity_id = v_comm_id;
  ASSERT v_bal = 2455.000, 'Balance after 490 kg actual OUTWARD must be 2945 - 490 = 2455 kg';

  -- 5. Insufficient stock check must evaluate Effective Weight (2500 KG actual even if estimated is 2000 KG)
  BEGIN
    PERFORM public.post_stock_transaction(
      v_biz_id, v_wh_id, 'OUTWARD', v_today_ist, NULL, NULL,
      'awt-insufficient', repeat('5', 64),
      jsonb_build_array(jsonb_build_object(
        'commodity_id', v_comm_id, 'entered_quantity', '40', 'entered_unit', 'BAG', 'bag_weight_kg', '50',
        'actual_weight', '2500', 'actual_weight_unit', 'KG'
      ))
    );
    RAISE EXCEPTION 'Expected P0422 insufficient stock when actual_weight_kg (2500) > balance (2455)';
  EXCEPTION WHEN SQLSTATE 'P0422' THEN NULL;
  END;

  RAISE NOTICE 'ALL ACTUAL WEIGHT TRACKING CHECKS PASSED!';
END;
$$;

ROLLBACK;
