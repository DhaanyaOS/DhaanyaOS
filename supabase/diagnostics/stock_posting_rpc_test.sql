-- ============================================================================
-- DhaanyaOS Stock Ledger — Migration 2A Test Script (post_stock_transaction)
-- ============================================================================
-- Non-destructive verification script (wrapped in BEGIN ... ROLLBACK).
-- Simulates verified Supabase JWT claims via request.jwt.claims + ROLE authenticated.
-- Note: Replace the placeholder UUIDs below with dedicated test business/user
--       UUIDs in a non-production database before running in SQL Editor / psql.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- Test Setup: Ephemeral test fixtures (rolled back at end)
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  v_owner_id UUID := '11111111-1111-4111-8111-111111111111';
  v_emp_id UUID := '22222222-2222-4222-8222-222222222222';
  v_other_owner_id UUID := '33333333-3333-4333-8333-333333333333';

  v_biz_id UUID := gen_random_uuid();
  v_other_biz_id UUID := gen_random_uuid();
  v_wh_active UUID := gen_random_uuid();
  v_wh_inactive UUID := gen_random_uuid();
  v_wh_other_biz UUID := gen_random_uuid();
  v_comm_toor UUID := gen_random_uuid();
  v_comm_unassigned UUID := gen_random_uuid();
  v_comm_other_biz UUID := gen_random_uuid();
  v_sub_mapped UUID := gen_random_uuid();
  v_sub_pending UUID := gen_random_uuid();

  v_today_ist DATE := (pg_catalog.now() AT TIME ZONE 'Asia/Kolkata')::DATE;
  v_hash_1 TEXT := repeat('a', 64);
  v_hash_2 TEXT := repeat('b', 64);
  v_hash_3 TEXT := repeat('c', 64);
  v_res JSONB;
  v_bal NUMERIC(20, 3);
  v_tx_count_before BIGINT;
  v_tx_count_after BIGINT;
  v_entry_count_before BIGINT;
  v_entry_count_after BIGINT;
BEGIN
  -- Create test auth users if not present
  INSERT INTO auth.users (id, email)
  VALUES
    (v_owner_id, 'test-owner@dhaanyaos.local'),
    (v_emp_id, 'test-emp@dhaanyaos.local'),
    (v_other_owner_id, 'test-other@dhaanyaos.local')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.businesses (id, name, business_type, is_active)
  VALUES
    (v_biz_id, 'Test Mill A', 'DAL_MILL', TRUE),
    (v_other_biz_id, 'Test Mill B', 'DAL_MILL', TRUE);

  INSERT INTO public.business_memberships (business_id, user_id, role, status)
  VALUES
    (v_biz_id, v_owner_id, 'OWNER', 'ACTIVE'),
    (v_biz_id, v_emp_id, 'EMPLOYEE', 'ACTIVE'),
    (v_other_biz_id, v_other_owner_id, 'OWNER', 'ACTIVE');

  INSERT INTO public.warehouses (id, business_id, warehouse_code, name, status)
  VALUES
    (v_wh_active, v_biz_id, 'WH-901', 'Active Test Godown', 'ACTIVE'),
    (v_wh_inactive, v_biz_id, 'WH-902', 'Inactive Test Godown', 'INACTIVE'),
    (v_wh_other_biz, v_other_biz_id, 'WH-903', 'Other Biz Godown', 'ACTIVE');

  INSERT INTO public.business_commodities (id, business_id, name, is_active, created_by)
  VALUES
    (v_comm_toor, v_biz_id, 'Test Toor', TRUE, v_owner_id),
    (v_comm_unassigned, v_biz_id, 'Test Unassigned Chana', TRUE, v_owner_id),
    (v_comm_other_biz, v_other_biz_id, 'Other Biz Moong', TRUE, v_other_owner_id);

  INSERT INTO public.warehouse_commodities (business_id, warehouse_id, commodity_id, created_by)
  VALUES
    (v_biz_id, v_wh_active, v_comm_toor, v_owner_id);

  INSERT INTO public.unregistered_commodities (id, business_id, warehouse_id, submitted_name, submitted_by, status, resolved_commodity_id)
  VALUES
    (v_sub_mapped, v_biz_id, v_wh_active, 'Toor Local', v_emp_id, 'MAPPED', v_comm_toor),
    (v_sub_pending, v_biz_id, v_wh_active, 'Pending Grain', v_emp_id, 'PENDING', NULL);

  -- Switch session context to OWNER (role authenticated + JWT sub = v_owner_id)
  PERFORM pg_catalog.set_config('request.jwt.claims', json_build_object('sub', v_owner_id::TEXT, 'role', 'authenticated')::TEXT, TRUE);
  EXECUTE 'SET LOCAL ROLE authenticated';

  -- 1. Successful OPENING (10 QUINTAL = 1000.000 KG)
  v_res := public.post_stock_transaction(
    v_biz_id, v_wh_active, 'OPENING', v_today_ist, 'OPEN-1', NULL, 'idem-open-1', v_hash_1,
    jsonb_build_array(jsonb_build_object('commodity_id', v_comm_toor, 'entered_quantity', '10', 'entered_unit', 'QUINTAL'))
  );
  ASSERT (v_res->>'idempotentReplay')::BOOLEAN = FALSE, 'Case 1 failed';

  -- 2. Duplicate OPENING rejection (23505)
  BEGIN
    PERFORM public.post_stock_transaction(
      v_biz_id, v_wh_active, 'OPENING', v_today_ist, 'OPEN-2', NULL, 'idem-open-2', v_hash_1,
      jsonb_build_array(jsonb_build_object('commodity_id', v_comm_toor, 'entered_quantity', '5', 'entered_unit', 'KG'))
    );
    RAISE EXCEPTION 'Case 2 expected duplicate OPENING failure';
  EXCEPTION WHEN unique_violation THEN
    NULL; -- Expected
  END;

  -- 3 & 6 & 7. Successful INWARD with BAG conversion + multiple same-commodity lines
  -- Line 1: 10.5 BAG * 50.000 kg = 525.000 kg; Line 2: 5 BAG * 48.500 kg = 242.500 kg (Total +767.500 kg -> 1767.500 kg)
  v_res := public.post_stock_transaction(
    v_biz_id, v_wh_active, 'INWARD', v_today_ist, 'IN-1', 'Mixed bags', 'idem-in-1', v_hash_2,
    jsonb_build_array(
      jsonb_build_object('commodity_id', v_comm_toor, 'entered_quantity', '10.5', 'entered_unit', 'BAG', 'bag_weight_kg', '50', 'source_unregistered_submission_id', v_sub_mapped),
      jsonb_build_object('commodity_id', v_comm_toor, 'entered_quantity', '5', 'entered_unit', 'BAG', 'bag_weight_kg', '48.5')
    )
  );
  ASSERT (v_res->>'idempotentReplay')::BOOLEAN = FALSE, 'Case 3/6/7 failed';

  -- 8. Idempotent retry returns existing transaction without changing balance
  v_res := public.post_stock_transaction(
    v_biz_id, v_wh_active, 'INWARD', v_today_ist, 'IN-1', 'Mixed bags', 'idem-in-1', v_hash_2,
    jsonb_build_array(
      jsonb_build_object('commodity_id', v_comm_toor, 'entered_quantity', '10.5', 'entered_unit', 'BAG', 'bag_weight_kg', '50', 'source_unregistered_submission_id', v_sub_mapped),
      jsonb_build_object('commodity_id', v_comm_toor, 'entered_quantity', '5', 'entered_unit', 'BAG', 'bag_weight_kg', '48.5')
    )
  );
  ASSERT (v_res->>'idempotentReplay')::BOOLEAN = TRUE, 'Case 8 failed';
  SELECT available_quantity_kg INTO v_bal
  FROM public.warehouse_commodity_balances
  WHERE business_id = v_biz_id AND warehouse_id = v_wh_active AND commodity_id = v_comm_toor;
  ASSERT v_bal = 1767.500, 'Case 8 balance changed on idempotent retry';

  -- 9. Same idempotency key / different payload hash raises P0409
  BEGIN
    PERFORM public.post_stock_transaction(
      v_biz_id, v_wh_active, 'INWARD', v_today_ist, 'IN-1', 'Changed', 'idem-in-1', v_hash_3,
      jsonb_build_array(jsonb_build_object('commodity_id', v_comm_toor, 'entered_quantity', '1', 'entered_unit', 'KG'))
    );
    RAISE EXCEPTION 'Case 9 expected P0409';
  EXCEPTION WHEN SQLSTATE 'P0409' THEN
    NULL; -- Expected
  END;

  -- 4. Successful OUTWARD (0.5 METRIC_TONNE = 500.000 kg -> remaining 1267.500 kg)
  v_res := public.post_stock_transaction(
    v_biz_id, v_wh_active, 'OUTWARD', v_today_ist, 'OUT-1', NULL, 'idem-out-1', v_hash_1,
    jsonb_build_array(jsonb_build_object('commodity_id', v_comm_toor, 'entered_quantity', '0.5', 'entered_unit', 'METRIC_TONNE'))
  );
  SELECT available_quantity_kg INTO v_bal
  FROM public.warehouse_commodity_balances
  WHERE business_id = v_biz_id AND warehouse_id = v_wh_active AND commodity_id = v_comm_toor;
  ASSERT v_bal = 1267.500, 'Case 4 balance mismatch';

  -- 5. Insufficient stock rejection (P0422) + verify no tx/entries created & balance unchanged
  SELECT COUNT(*) INTO v_tx_count_before FROM public.stock_transactions WHERE business_id = v_biz_id;
  SELECT COUNT(*) INTO v_entry_count_before FROM public.stock_ledger_entries WHERE business_id = v_biz_id;
  BEGIN
    PERFORM public.post_stock_transaction(
      v_biz_id, v_wh_active, 'OUTWARD', v_today_ist, 'OUT-2', NULL, 'idem-out-2', v_hash_1,
      jsonb_build_array(jsonb_build_object('commodity_id', v_comm_toor, 'entered_quantity', '2000', 'entered_unit', 'KG'))
    );
    RAISE EXCEPTION 'Case 5 expected P0422';
  EXCEPTION WHEN SQLSTATE 'P0422' THEN
    NULL; -- Expected
  END;
  SELECT COUNT(*) INTO v_tx_count_after FROM public.stock_transactions WHERE business_id = v_biz_id;
  SELECT COUNT(*) INTO v_entry_count_after FROM public.stock_ledger_entries WHERE business_id = v_biz_id;
  SELECT available_quantity_kg INTO v_bal
  FROM public.warehouse_commodity_balances
  WHERE business_id = v_biz_id AND warehouse_id = v_wh_active AND commodity_id = v_comm_toor;
  ASSERT v_tx_count_after = v_tx_count_before, 'Failed OUTWARD created a transaction';
  ASSERT v_entry_count_after = v_entry_count_before, 'Failed OUTWARD created ledger entries';
  ASSERT v_bal = 1267.500, 'Failed OUTWARD modified balance';

  -- 11. Inactive warehouse rejection
  BEGIN
    PERFORM public.post_stock_transaction(
      v_biz_id, v_wh_inactive, 'INWARD', v_today_ist, NULL, NULL, 'idem-inact-1', v_hash_1,
      jsonb_build_array(jsonb_build_object('commodity_id', v_comm_toor, 'entered_quantity', '10', 'entered_unit', 'KG'))
    );
    RAISE EXCEPTION 'Case 11 expected inactive warehouse rejection';
  EXCEPTION WHEN SQLSTATE '22023' THEN
    NULL; -- Expected
  END;

  -- 14. Future date rejection
  BEGIN
    PERFORM public.post_stock_transaction(
      v_biz_id, v_wh_active, 'INWARD', v_today_ist + 1, NULL, NULL, 'idem-fut-1', v_hash_1,
      jsonb_build_array(jsonb_build_object('commodity_id', v_comm_toor, 'entered_quantity', '10', 'entered_unit', 'KG'))
    );
    RAISE EXCEPTION 'Case 14 expected future date rejection';
  EXCEPTION WHEN SQLSTATE '22023' THEN
    NULL; -- Expected
  END;

  -- 15. Unmapped (PENDING) source submission rejection
  BEGIN
    PERFORM public.post_stock_transaction(
      v_biz_id, v_wh_active, 'INWARD', v_today_ist, NULL, NULL, 'idem-unmap-1', v_hash_1,
      jsonb_build_array(jsonb_build_object('commodity_id', v_comm_toor, 'entered_quantity', '10', 'entered_unit', 'KG', 'source_unregistered_submission_id', v_sub_pending))
    );
    RAISE EXCEPTION 'Case 15 expected unmapped submission rejection';
  EXCEPTION WHEN SQLSTATE '22023' THEN
    NULL; -- Expected
  END;

  -- 16. Reject commodity belonging to business but not assigned to selected warehouse
  BEGIN
    PERFORM public.post_stock_transaction(
      v_biz_id, v_wh_active, 'INWARD', v_today_ist, NULL, NULL, 'idem-unassigned-comm', v_hash_1,
      jsonb_build_array(jsonb_build_object('commodity_id', v_comm_unassigned, 'entered_quantity', '10', 'entered_unit', 'KG'))
    );
    RAISE EXCEPTION 'Case 16 expected unassigned commodity rejection';
  EXCEPTION WHEN SQLSTATE '22023' THEN
    NULL; -- Expected
  END;

  -- 17. Reject warehouse belonging to another business
  BEGIN
    PERFORM public.post_stock_transaction(
      v_biz_id, v_wh_other_biz, 'INWARD', v_today_ist, NULL, NULL, 'idem-other-wh', v_hash_1,
      jsonb_build_array(jsonb_build_object('commodity_id', v_comm_toor, 'entered_quantity', '10', 'entered_unit', 'KG'))
    );
    RAISE EXCEPTION 'Case 17 expected other-business warehouse rejection';
  EXCEPTION WHEN SQLSTATE 'P0002' THEN
    NULL; -- Expected
  END;

  -- 18. Reject commodity belonging to another business
  BEGIN
    PERFORM public.post_stock_transaction(
      v_biz_id, v_wh_active, 'INWARD', v_today_ist, NULL, NULL, 'idem-other-comm', v_hash_1,
      jsonb_build_array(jsonb_build_object('commodity_id', v_comm_other_biz, 'entered_quantity', '10', 'entered_unit', 'KG'))
    );
    RAISE EXCEPTION 'Case 18 expected other-business commodity rejection';
  EXCEPTION WHEN SQLSTATE '22023' THEN
    NULL; -- Expected
  END;

  -- 19. Reject BAG without bag_weight_kg
  BEGIN
    PERFORM public.post_stock_transaction(
      v_biz_id, v_wh_active, 'INWARD', v_today_ist, NULL, NULL, 'idem-bag-no-wt', v_hash_1,
      jsonb_build_array(jsonb_build_object('commodity_id', v_comm_toor, 'entered_quantity', '10', 'entered_unit', 'BAG'))
    );
    RAISE EXCEPTION 'Case 19 expected missing bag_weight_kg rejection';
  EXCEPTION WHEN SQLSTATE '22023' THEN
    NULL; -- Expected
  END;

  -- 20. Reject invalid unit and zero/negative quantities
  BEGIN
    PERFORM public.post_stock_transaction(
      v_biz_id, v_wh_active, 'INWARD', v_today_ist, NULL, NULL, 'idem-bad-unit', v_hash_1,
      jsonb_build_array(jsonb_build_object('commodity_id', v_comm_toor, 'entered_quantity', '10', 'entered_unit', 'LITER'))
    );
    RAISE EXCEPTION 'Case 20a expected invalid unit rejection';
  EXCEPTION WHEN SQLSTATE '22023' THEN
    NULL; -- Expected
  END;

  BEGIN
    PERFORM public.post_stock_transaction(
      v_biz_id, v_wh_active, 'INWARD', v_today_ist, NULL, NULL, 'idem-zero-qty', v_hash_1,
      jsonb_build_array(jsonb_build_object('commodity_id', v_comm_toor, 'entered_quantity', '0', 'entered_unit', 'KG'))
    );
    RAISE EXCEPTION 'Case 20b expected zero quantity rejection';
  EXCEPTION WHEN SQLSTATE '22023' THEN
    NULL; -- Expected
  END;

  BEGIN
    PERFORM public.post_stock_transaction(
      v_biz_id, v_wh_active, 'INWARD', v_today_ist, NULL, NULL, 'idem-neg-qty', v_hash_1,
      jsonb_build_array(jsonb_build_object('commodity_id', v_comm_toor, 'entered_quantity', '-5', 'entered_unit', 'KG'))
    );
    RAISE EXCEPTION 'Case 20c expected negative quantity rejection';
  EXCEPTION WHEN SQLSTATE '22023' THEN
    NULL; -- Expected
  END;

  -- 21. Document sequence boundary: 999999 -> STK-1000000
  EXECUTE 'RESET ROLE';
  UPDATE public.stock_document_sequences
  SET last_number = 999999
  WHERE business_id = v_biz_id;
  EXECUTE 'SET LOCAL ROLE authenticated';

  v_res := public.post_stock_transaction(
    v_biz_id, v_wh_active, 'INWARD', v_today_ist, 'SEQ-BOUNDARY', NULL, 'idem-seq-1000000', v_hash_1,
    jsonb_build_array(jsonb_build_object('commodity_id', v_comm_toor, 'entered_quantity', '1', 'entered_unit', 'KG'))
  );
  ASSERT (v_res->'transaction'->>'document_number') = 'STK-1000000',
    'Case 21 failed: expected STK-1000000, got ' || COALESCE(v_res->'transaction'->>'document_number', '<NULL>');

  -- 10. Cross-business access rejection (other owner cannot post to v_biz_id)
  PERFORM pg_catalog.set_config('request.jwt.claims', json_build_object('sub', v_other_owner_id::TEXT, 'role', 'authenticated')::TEXT, TRUE);
  BEGIN
    PERFORM public.post_stock_transaction(
      v_biz_id, v_wh_active, 'INWARD', v_today_ist, NULL, NULL, 'idem-cross-1', v_hash_1,
      jsonb_build_array(jsonb_build_object('commodity_id', v_comm_toor, 'entered_quantity', '10', 'entered_unit', 'KG'))
    );
    RAISE EXCEPTION 'Case 10 expected 42501';
  EXCEPTION WHEN SQLSTATE '42501' THEN
    NULL; -- Expected
  END;

  -- 13. Unauthorized EMPLOYEE rejection
  PERFORM pg_catalog.set_config('request.jwt.claims', json_build_object('sub', v_emp_id::TEXT, 'role', 'authenticated')::TEXT, TRUE);
  BEGIN
    PERFORM public.post_stock_transaction(
      v_biz_id, v_wh_active, 'INWARD', v_today_ist, NULL, NULL, 'idem-emp-1', v_hash_1,
      jsonb_build_array(jsonb_build_object('commodity_id', v_comm_toor, 'entered_quantity', '10', 'entered_unit', 'KG'))
    );
    RAISE EXCEPTION 'Case 13 expected 42501';
  EXCEPTION WHEN SQLSTATE '42501' THEN
    NULL; -- Expected
  END;

  RAISE NOTICE 'All single-session assertions passed (rolling back transaction).';
END
$$;

ROLLBACK;

-- ----------------------------------------------------------------------------
-- Case 12 (Two-Session Concurrency Test Instructions):
-- In two separate psql / API connections with balance = 1000 KG:
--   Session A: BEGIN; SELECT public.post_stock_transaction(..., 'OUTWARD', ..., 700 KG); -- holds FOR UPDATE
--   Session B: SELECT public.post_stock_transaction(..., 'OUTWARD', ..., 700 KG);       -- blocks on FOR UPDATE
--   Session A: COMMIT; -> succeeds, balance = 300 KG
--   Session B: immediately wakes up and fails with SQLSTATE P0422 (Insufficient stock: 300 < 700).
-- ----------------------------------------------------------------------------
