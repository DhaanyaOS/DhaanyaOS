-- ============================================================================
-- DhaanyaOS Stock Ledger - Migration 2B.1 Test Script
-- ============================================================================
-- Non-destructive fixture test wrapped in BEGIN ... ROLLBACK.
-- Run only in a non-production Supabase database using the postgres role.
-- The test simulates auth.uid() with request.jwt.claims and ROLE authenticated.
-- Placeholder auth UUIDs must be unused in the test project.
-- ============================================================================

BEGIN;

DO $$
DECLARE
  v_owner_id UUID := '11111111-1111-4111-8111-111111111111';
  v_admin_id UUID := '55555555-5555-4555-8555-555555555555';
  v_employee_id UUID := '22222222-2222-4222-8222-222222222222';
  v_other_employee_id UUID := '33333333-3333-4333-8333-333333333333';
  v_other_owner_id UUID := '44444444-4444-4444-8444-444444444444';

  v_business_id UUID := pg_catalog.gen_random_uuid();
  v_other_business_id UUID := pg_catalog.gen_random_uuid();
  v_warehouse_id UUID := pg_catalog.gen_random_uuid();
  v_inactive_warehouse_id UUID := pg_catalog.gen_random_uuid();
  v_unassigned_warehouse_id UUID := pg_catalog.gen_random_uuid();
  v_other_warehouse_id UUID := pg_catalog.gen_random_uuid();
  v_commodity_id UUID := pg_catalog.gen_random_uuid();
  v_unassigned_commodity_id UUID := pg_catalog.gen_random_uuid();
  v_other_commodity_id UUID := pg_catalog.gen_random_uuid();
  v_mapped_source_id UUID := pg_catalog.gen_random_uuid();
  v_pending_source_id UUID := pg_catalog.gen_random_uuid();

  v_today_ist DATE := (pg_catalog.now() AT TIME ZONE 'Asia/Kolkata')::DATE;
  v_items JSONB;
  v_limit_items_200 JSONB;
  v_limit_items_201 JSONB;
  v_canonical_payload JSONB;
  v_canonical_hash TEXT;
  v_res JSONB;
  v_submission_id UUID;
  v_limit_submission_id UUID;
  v_other_submission_id UUID;
  v_original_updated_at TIMESTAMPTZ;
  v_review_count_before BIGINT;
  v_submission_count_before BIGINT;
  v_item_count_before BIGINT;
  v_ledger_count_before BIGINT;
  v_balance_count_before BIGINT;
  v_failed BOOLEAN;
  v_review RECORD;
BEGIN
  INSERT INTO auth.users (id, email)
  VALUES
    (v_owner_id, 'stock-2b-owner@dhaanyaos.local'),
    (v_admin_id, 'stock-2b-admin@dhaanyaos.local'),
    (v_employee_id, 'stock-2b-employee@dhaanyaos.local'),
    (v_other_employee_id, 'stock-2b-other-employee@dhaanyaos.local'),
    (v_other_owner_id, 'stock-2b-other-owner@dhaanyaos.local')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.businesses (id, name, business_type, is_active)
  VALUES
    (v_business_id, 'Stock Submission Test A', 'DAL_MILL', TRUE),
    (v_other_business_id, 'Stock Submission Test B', 'DAL_MILL', TRUE);

  INSERT INTO public.business_memberships (business_id, user_id, role, status)
  VALUES
    (v_business_id, v_owner_id, 'OWNER', 'ACTIVE'),
    (v_business_id, v_admin_id, 'ADMIN', 'ACTIVE'),
    (v_business_id, v_employee_id, 'EMPLOYEE', 'ACTIVE'),
    (v_business_id, v_other_employee_id, 'EMPLOYEE', 'ACTIVE'),
    (v_other_business_id, v_other_owner_id, 'OWNER', 'ACTIVE');

  INSERT INTO public.warehouses (id, business_id, warehouse_code, name, status)
  VALUES
    (v_warehouse_id, v_business_id, 'T-' || pg_catalog.substr(v_warehouse_id::TEXT, 1, 8), 'Active Test Warehouse', 'ACTIVE'),
    (v_inactive_warehouse_id, v_business_id, 'T-' || pg_catalog.substr(v_inactive_warehouse_id::TEXT, 1, 8), 'Inactive Test Warehouse', 'INACTIVE'),
    (v_unassigned_warehouse_id, v_business_id, 'T-' || pg_catalog.substr(v_unassigned_warehouse_id::TEXT, 1, 8), 'Unassigned Test Warehouse', 'ACTIVE'),
    (v_other_warehouse_id, v_other_business_id, 'T-' || pg_catalog.substr(v_other_warehouse_id::TEXT, 1, 8), 'Other Business Warehouse', 'ACTIVE');

  INSERT INTO public.business_commodities (id, business_id, name, is_active, created_by)
  VALUES
    (v_commodity_id, v_business_id, 'Submission Test Commodity', TRUE, v_owner_id),
    (v_unassigned_commodity_id, v_business_id, 'Unassigned Test Commodity', TRUE, v_owner_id),
    (v_other_commodity_id, v_other_business_id, 'Other Business Commodity', TRUE, v_other_owner_id);

  INSERT INTO public.warehouse_commodities (business_id, warehouse_id, commodity_id, created_by)
  VALUES (v_business_id, v_warehouse_id, v_commodity_id, v_owner_id);

  INSERT INTO public.warehouse_assignments (business_id, user_id, warehouse_id, status, assigned_by)
  VALUES
    (v_business_id, v_employee_id, v_warehouse_id, 'ACTIVE', v_owner_id),
    (v_business_id, v_employee_id, v_inactive_warehouse_id, 'ACTIVE', v_owner_id),
    (v_business_id, v_other_employee_id, v_warehouse_id, 'ACTIVE', v_owner_id);

  INSERT INTO public.unregistered_commodities (
    id, business_id, warehouse_id, submitted_name, submitted_by, status, resolved_commodity_id
  )
  VALUES
    (v_mapped_source_id, v_business_id, v_warehouse_id, 'Mapped Test Source', v_employee_id, 'MAPPED', v_commodity_id),
    (v_pending_source_id, v_business_id, v_warehouse_id, 'Pending Test Source', v_employee_id, 'PENDING', NULL);

  PERFORM pg_catalog.set_config(
    'request.jwt.claims',
    pg_catalog.json_build_object('sub', v_employee_id::TEXT, 'role', 'authenticated')::TEXT,
    TRUE
  );
  EXECUTE 'SET LOCAL ROLE authenticated';

  SELECT pg_catalog.count(*) INTO v_ledger_count_before
  FROM public.stock_ledger_entries WHERE business_id = v_business_id;
  SELECT pg_catalog.count(*) INTO v_balance_count_before
  FROM public.warehouse_commodity_balances WHERE business_id = v_business_id;
  ASSERT v_ledger_count_before = 0 AND v_balance_count_before = 0,
    'Fixture business unexpectedly already has ledger or balance rows';

  v_items := pg_catalog.jsonb_build_array(
    pg_catalog.jsonb_build_object(
      'commodity_id', v_commodity_id,
      'entered_quantity', '2.5',
      'entered_unit', 'BAG',
      'bag_weight_kg', '50',
      'source_unregistered_submission_id', v_mapped_source_id
    ),
    pg_catalog.jsonb_build_object(
      'commodity_id', v_commodity_id,
      'entered_quantity', '3',
      'entered_unit', 'KG'
    )
  );

  -- Successful employee submission; multiple lines for the same commodity.
  v_res := public.submit_stock_transaction(
    v_business_id, v_warehouse_id, 'INWARD', v_today_ist,
    'idem-submit-1', v_items, NULL, 'SUB-1', 'Employee submission'
  );
  ASSERT (v_res->>'idempotentReplay')::BOOLEAN = FALSE, 'Initial submission unexpectedly replayed';
  v_submission_id := (v_res->'submission'->>'id')::UUID;
  v_original_updated_at := (v_res->'submission'->>'updated_at')::TIMESTAMPTZ;
  ASSERT (v_res->'submission'->>'status') = 'PENDING_APPROVAL', 'Submission is not pending';
  ASSERT jsonb_array_length(v_res->'items') = 2, 'Submission did not preserve both lines';
  ASSERT (v_res->'items'->0->>'line_order')::INTEGER = 1, 'First line order was not preserved';
  ASSERT (v_res->'items'->1->>'line_order')::INTEGER = 2, 'Second line order was not preserved';
  ASSERT (v_res->'items'->0->>'source_unregistered_submission_id')::UUID = v_mapped_source_id,
    'Mapped source ID was not preserved';
  ASSERT (v_res->'submission'->>'request_payload_hash') ~ '^[0-9a-f]{64}$',
    'Canonical payload hash was not persisted';

  v_canonical_payload := pg_catalog.jsonb_build_object(
    'business_id', v_business_id,
    'warehouse_id', v_warehouse_id,
    'transaction_type', 'INWARD',
    'transaction_date', v_today_ist,
    'reference_number', 'SUB-1',
    'notes', 'Employee submission',
    'items', pg_catalog.jsonb_build_array(
      pg_catalog.jsonb_build_object(
        'commodity_id', v_commodity_id,
        'entered_quantity', 2.5::NUMERIC(12, 3),
        'entered_unit', 'BAG',
        'bag_weight_kg', 50::NUMERIC(8, 3),
        'source_unregistered_submission_id', v_mapped_source_id
      ),
      pg_catalog.jsonb_build_object(
        'commodity_id', v_commodity_id,
        'entered_quantity', 3::NUMERIC(12, 3),
        'entered_unit', 'KG',
        'bag_weight_kg', NULL::NUMERIC(8, 3),
        'source_unregistered_submission_id', NULL::UUID
      )
    )
  );
  v_canonical_hash := pg_catalog.encode(
    pg_catalog.sha256(pg_catalog.convert_to(v_canonical_payload::TEXT, 'UTF8')),
    'hex'
  );
  v_res := public.submit_stock_transaction(
    v_business_id, v_warehouse_id, 'INWARD', v_today_ist,
    'idem-valid-supplied-hash', v_items, v_canonical_hash, 'SUB-1', 'Employee submission'
  );
  ASSERT (v_res->'submission'->>'request_payload_hash') = v_canonical_hash,
    'Matching caller-supplied canonical hash was not accepted';

  -- Idempotent retry returns the original and does not append another review.
  SELECT pg_catalog.count(*) INTO v_review_count_before
  FROM public.stock_transaction_reviews WHERE submission_id = v_submission_id;
  v_res := public.submit_stock_transaction(
    v_business_id, v_warehouse_id, 'INWARD', v_today_ist,
    'idem-submit-1', v_items, NULL, 'SUB-1', 'Employee submission'
  );
  ASSERT (v_res->>'idempotentReplay')::BOOLEAN = TRUE, 'Same payload was not idempotent';
  ASSERT (v_res->'submission'->>'id')::UUID = v_submission_id, 'Retry returned a different submission';
  ASSERT (SELECT pg_catalog.count(*) FROM public.stock_transaction_reviews WHERE submission_id = v_submission_id)
    = v_review_count_before, 'Idempotent retry appended another review';

  SELECT pg_catalog.jsonb_agg(
    pg_catalog.jsonb_build_object(
      'commodity_id', v_commodity_id,
      'entered_quantity', '1',
      'entered_unit', 'KG'
    ) ORDER BY n
  )
  INTO v_limit_items_200
  FROM pg_catalog.generate_series(1, 200) AS lines(n);

  SELECT pg_catalog.jsonb_agg(
    pg_catalog.jsonb_build_object(
      'commodity_id', v_commodity_id,
      'entered_quantity', '1',
      'entered_unit', 'KG'
    ) ORDER BY n
  )
  INTO v_limit_items_201
  FROM pg_catalog.generate_series(1, 201) AS lines(n);

  -- The maximum of 200 lines is accepted by submission.
  v_res := public.submit_stock_transaction(
    v_business_id, v_warehouse_id, 'INWARD', v_today_ist,
    'idem-limit-submit-200', v_limit_items_200
  );
  v_limit_submission_id := (v_res->'submission'->>'id')::UUID;
  ASSERT jsonb_array_length(v_res->'items') = 200,
    'Submission with 200 line items was not accepted';

  -- 201 lines are rejected by submission before any write is made.
  v_failed := FALSE;
  BEGIN
    PERFORM public.submit_stock_transaction(
      v_business_id, v_warehouse_id, 'INWARD', v_today_ist,
      'idem-limit-submit-201', v_limit_items_201
    );
  EXCEPTION WHEN SQLSTATE '22023' THEN
    v_failed := TRUE;
  END;
  ASSERT v_failed, 'Submission with 201 line items was accepted';

  -- The maximum of 200 lines is accepted by edit.
  v_res := public.edit_stock_transaction_submission(
    v_limit_submission_id,
    (v_res->'submission'->>'updated_at')::TIMESTAMPTZ,
    v_today_ist,
    v_limit_items_200
  );
  ASSERT jsonb_array_length(v_res->'items') = 200,
    'Edit with 200 line items was not accepted';

  -- 201 lines are rejected by edit and preserve the existing 200 lines.
  v_failed := FALSE;
  BEGIN
    PERFORM public.edit_stock_transaction_submission(
      v_limit_submission_id,
      (v_res->'submission'->>'updated_at')::TIMESTAMPTZ,
      v_today_ist,
      v_limit_items_201
    );
  EXCEPTION WHEN SQLSTATE '22023' THEN
    v_failed := TRUE;
  END;
  ASSERT v_failed, 'Edit with 201 line items was accepted';
  ASSERT (
    SELECT pg_catalog.count(*)
    FROM public.stock_transaction_submission_items
    WHERE submission_id = v_limit_submission_id
  ) = 200, 'Rejected 201-line edit changed the existing 200 line items';

  v_failed := FALSE;
  BEGIN
    PERFORM public.submit_stock_transaction(
      v_business_id, v_warehouse_id, 'INWARD', v_today_ist,
      'idem-submit-1', pg_catalog.jsonb_build_array(
        pg_catalog.jsonb_build_object('commodity_id', v_commodity_id, 'entered_quantity', '9', 'entered_unit', 'KG')
      ), NULL, 'SUB-1', 'Changed payload'
    );
  EXCEPTION WHEN SQLSTATE 'P0409' THEN
    v_failed := TRUE;
  END;
  ASSERT v_failed, 'Same idempotency key with changed payload did not raise P0409';

  v_failed := FALSE;
  BEGIN
    PERFORM public.submit_stock_transaction(
      v_business_id, v_warehouse_id, 'INWARD', v_today_ist,
      'idem-bad-supplied-hash', v_items, pg_catalog.repeat('a', 64), NULL, NULL
    );
  EXCEPTION WHEN SQLSTATE '22023' THEN
    v_failed := TRUE;
  END;
  ASSERT v_failed, 'Mismatched caller-supplied hash was not rejected';

  -- Assignment, warehouse status, role, and business isolation.
  v_failed := FALSE;
  BEGIN
    PERFORM public.submit_stock_transaction(
      v_business_id, v_unassigned_warehouse_id, 'INWARD', v_today_ist,
      'idem-unassigned-wh', v_items
    );
  EXCEPTION WHEN SQLSTATE '42501' THEN
    v_failed := TRUE;
  END;
  ASSERT v_failed, 'Employee submitted to an unassigned warehouse';

  v_failed := FALSE;
  BEGIN
    PERFORM public.submit_stock_transaction(
      v_business_id, v_inactive_warehouse_id, 'INWARD', v_today_ist,
      'idem-inactive-wh', v_items
    );
  EXCEPTION WHEN SQLSTATE '22023' THEN
    v_failed := TRUE;
  END;
  ASSERT v_failed, 'Employee submitted to an inactive warehouse';

  PERFORM pg_catalog.set_config(
    'request.jwt.claims',
    pg_catalog.json_build_object('sub', v_owner_id::TEXT, 'role', 'authenticated')::TEXT,
    TRUE
  );
  v_failed := FALSE;
  BEGIN
    PERFORM public.submit_stock_transaction(
      v_business_id, v_warehouse_id, 'INWARD', v_today_ist,
      'idem-owner-submit', v_items
    );
  EXCEPTION WHEN SQLSTATE '42501' THEN
    v_failed := TRUE;
  END;
  ASSERT v_failed, 'Owner/admin used employee submission RPC';

  PERFORM pg_catalog.set_config(
    'request.jwt.claims',
    pg_catalog.json_build_object('sub', v_admin_id::TEXT, 'role', 'authenticated')::TEXT,
    TRUE
  );
  v_failed := FALSE;
  BEGIN
    PERFORM public.submit_stock_transaction(
      v_business_id, v_warehouse_id, 'INWARD', v_today_ist,
      'idem-admin-submit', v_items
    );
  EXCEPTION WHEN SQLSTATE '42501' THEN
    v_failed := TRUE;
  END;
  ASSERT v_failed, 'Admin used employee submission RPC';

  PERFORM pg_catalog.set_config(
    'request.jwt.claims',
    pg_catalog.json_build_object('sub', v_employee_id::TEXT, 'role', 'authenticated')::TEXT,
    TRUE
  );
  v_failed := FALSE;
  BEGIN
    PERFORM public.submit_stock_transaction(
      v_other_business_id, v_other_warehouse_id, 'INWARD', v_today_ist,
      'idem-cross-business', pg_catalog.jsonb_build_array(
        pg_catalog.jsonb_build_object('commodity_id', v_other_commodity_id, 'entered_quantity', '1', 'entered_unit', 'KG')
      )
    );
  EXCEPTION WHEN SQLSTATE '42501' THEN
    v_failed := TRUE;
  END;
  ASSERT v_failed, 'Employee submitted across business boundary';

  -- Invalid and unassigned commodities; unit, quantity, BAG, source, and date validation.
  v_failed := FALSE;
  BEGIN
    PERFORM public.submit_stock_transaction(
      v_business_id, v_warehouse_id, 'INWARD', v_today_ist,
      'idem-other-commodity', pg_catalog.jsonb_build_array(
        pg_catalog.jsonb_build_object('commodity_id', v_other_commodity_id, 'entered_quantity', '1', 'entered_unit', 'KG')
      )
    );
  EXCEPTION WHEN SQLSTATE '22023' THEN
    v_failed := TRUE;
  END;
  ASSERT v_failed, 'Commodity from another business was accepted';

  v_failed := FALSE;
  BEGIN
    PERFORM public.submit_stock_transaction(
      v_business_id, v_warehouse_id, 'INWARD', v_today_ist,
      'idem-unassigned-commodity', pg_catalog.jsonb_build_array(
        pg_catalog.jsonb_build_object('commodity_id', v_unassigned_commodity_id, 'entered_quantity', '1', 'entered_unit', 'KG')
      )
    );
  EXCEPTION WHEN SQLSTATE '22023' THEN
    v_failed := TRUE;
  END;
  ASSERT v_failed, 'Unassigned commodity was accepted';

  v_failed := FALSE;
  BEGIN
    PERFORM public.submit_stock_transaction(
      v_business_id, v_warehouse_id, 'INWARD', v_today_ist,
      'idem-bad-bag-weight', pg_catalog.jsonb_build_array(
        pg_catalog.jsonb_build_object('commodity_id', v_commodity_id, 'entered_quantity', '1', 'entered_unit', 'BAG', 'bag_weight_kg', '10000.001')
      )
    );
  EXCEPTION WHEN SQLSTATE '22023' THEN
    v_failed := TRUE;
  END;
  ASSERT v_failed, 'Out-of-range BAG weight was accepted';

  v_failed := FALSE;
  BEGIN
    PERFORM public.submit_stock_transaction(
      v_business_id, v_warehouse_id, 'INWARD', v_today_ist,
      'idem-bag-unit-mismatch', pg_catalog.jsonb_build_array(
        pg_catalog.jsonb_build_object('commodity_id', v_commodity_id, 'entered_quantity', '1', 'entered_unit', 'KG', 'bag_weight_kg', '50')
      )
    );
  EXCEPTION WHEN SQLSTATE '22023' THEN
    v_failed := TRUE;
  END;
  ASSERT v_failed, 'BAG weight on non-BAG unit was accepted';

  v_failed := FALSE;
  BEGIN
    PERFORM public.submit_stock_transaction(
      v_business_id, v_warehouse_id, 'INWARD', v_today_ist,
      'idem-bad-unit', pg_catalog.jsonb_build_array(
        pg_catalog.jsonb_build_object('commodity_id', v_commodity_id, 'entered_quantity', '1', 'entered_unit', 'LITER')
      )
    );
  EXCEPTION WHEN SQLSTATE '22023' THEN
    v_failed := TRUE;
  END;
  ASSERT v_failed, 'Invalid unit was accepted';

  v_failed := FALSE;
  BEGIN
    PERFORM public.submit_stock_transaction(
      v_business_id, v_warehouse_id, 'INWARD', v_today_ist,
      'idem-bad-quantity', pg_catalog.jsonb_build_array(
        pg_catalog.jsonb_build_object('commodity_id', v_commodity_id, 'entered_quantity', '0', 'entered_unit', 'KG')
      )
    );
  EXCEPTION WHEN SQLSTATE '22023' THEN
    v_failed := TRUE;
  END;
  ASSERT v_failed, 'Zero quantity was accepted';

  v_failed := FALSE;
  BEGIN
    PERFORM public.submit_stock_transaction(
      v_business_id, v_warehouse_id, 'INWARD', v_today_ist,
      'idem-pending-source', pg_catalog.jsonb_build_array(
        pg_catalog.jsonb_build_object(
          'commodity_id', v_commodity_id, 'entered_quantity', '1', 'entered_unit', 'KG',
          'source_unregistered_submission_id', v_pending_source_id
        )
      )
    );
  EXCEPTION WHEN SQLSTATE '22023' THEN
    v_failed := TRUE;
  END;
  ASSERT v_failed, 'PENDING unregistered source was accepted';

  v_failed := FALSE;
  BEGIN
    PERFORM public.submit_stock_transaction(
      v_business_id, v_warehouse_id, 'INWARD', v_today_ist + 1,
      'idem-future-date', v_items
    );
  EXCEPTION WHEN SQLSTATE '22023' THEN
    v_failed := TRUE;
  END;
  ASSERT v_failed, 'Future transaction date was accepted';

  -- A later invalid item must leave no header, lines, or review behind.
  SELECT pg_catalog.count(*) INTO v_submission_count_before
  FROM public.stock_transaction_submissions WHERE business_id = v_business_id;
  SELECT pg_catalog.count(*) INTO v_item_count_before
  FROM public.stock_transaction_submission_items WHERE business_id = v_business_id;
  SELECT pg_catalog.count(*) INTO v_review_count_before
  FROM public.stock_transaction_reviews WHERE business_id = v_business_id;
  v_failed := FALSE;
  BEGIN
    PERFORM public.submit_stock_transaction(
      v_business_id, v_warehouse_id, 'INWARD', v_today_ist,
      'idem-atomic-failure', pg_catalog.jsonb_build_array(
        pg_catalog.jsonb_build_object('commodity_id', v_commodity_id, 'entered_quantity', '1', 'entered_unit', 'KG'),
        pg_catalog.jsonb_build_object('commodity_id', v_commodity_id, 'entered_quantity', '-1', 'entered_unit', 'KG')
      )
    );
  EXCEPTION WHEN SQLSTATE '22023' THEN
    v_failed := TRUE;
  END;
  ASSERT v_failed, 'Invalid second line did not fail';
  ASSERT (SELECT pg_catalog.count(*) FROM public.stock_transaction_submissions WHERE business_id = v_business_id)
    = v_submission_count_before, 'Failed submission left a header';
  ASSERT (SELECT pg_catalog.count(*) FROM public.stock_transaction_submission_items WHERE business_id = v_business_id)
    = v_item_count_before, 'Failed submission left lines';
  ASSERT (SELECT pg_catalog.count(*) FROM public.stock_transaction_reviews WHERE business_id = v_business_id)
    = v_review_count_before, 'Failed submission left a review';

  -- Edit pending submission and check complete before/after snapshots.
  v_res := public.edit_stock_transaction_submission(
    v_submission_id, v_original_updated_at, v_today_ist,
    pg_catalog.jsonb_build_array(
      pg_catalog.jsonb_build_object('commodity_id', v_commodity_id, 'entered_quantity', '4', 'entered_unit', 'BAG', 'bag_weight_kg', '42')
    ), NULL, 'SUB-1-EDITED', 'Edited employee submission'
  );
  ASSERT (v_res->'submission'->>'status') = 'PENDING_APPROVAL', 'Edit changed submission status';
  ASSERT (v_res->'submission'->>'reference_number') = 'SUB-1-EDITED', 'Edit did not update reference number';
  ASSERT (v_res->'submission'->>'request_payload_hash') ~ '^[0-9a-f]{64}$', 'Edit did not update payload hash';

  SELECT pg_catalog.count(*) INTO v_review_count_before
  FROM public.stock_transaction_reviews WHERE submission_id = v_submission_id;
  ASSERT v_review_count_before = 2, 'Submit/edit review count is not two';
  SELECT * INTO v_review
  FROM public.stock_transaction_reviews
  WHERE submission_id = v_submission_id AND event_type = 'SUBMITTED';
  ASSERT v_review.actor_user_id = v_employee_id, 'SUBMITTED actor does not match auth.uid()';
  ASSERT v_review.before_snapshot IS NULL, 'SUBMITTED before snapshot should be NULL';
  ASSERT jsonb_array_length(v_review.after_snapshot->'items') = 2, 'SUBMITTED after snapshot is incomplete';

  SELECT * INTO v_review
  FROM public.stock_transaction_reviews
  WHERE submission_id = v_submission_id AND event_type = 'EDITED';
  ASSERT v_review.actor_user_id = v_employee_id, 'EDITED actor does not match auth.uid()';
  ASSERT (v_review.before_snapshot->'submission'->>'reference_number') = 'SUB-1', 'EDITED before snapshot is incomplete';
  ASSERT (v_review.before_snapshot->'items'->0->>'entered_quantity')::NUMERIC = 2.500,
    'EDITED before snapshot did not preserve original line';
  ASSERT (v_review.after_snapshot->'submission'->>'reference_number') = 'SUB-1-EDITED', 'EDITED after snapshot is incomplete';
  ASSERT (v_review.after_snapshot->'items'->0->>'entered_quantity')::NUMERIC = 4.000,
    'EDITED after snapshot did not preserve edited line';

  v_failed := FALSE;
  BEGIN
    PERFORM public.edit_stock_transaction_submission(
      v_submission_id, v_original_updated_at, v_today_ist,
      pg_catalog.jsonb_build_array(
        pg_catalog.jsonb_build_object('commodity_id', v_commodity_id, 'entered_quantity', '5', 'entered_unit', 'KG')
      )
    );
  EXCEPTION WHEN SQLSTATE '40001' THEN
    v_failed := TRUE;
  END;
  ASSERT v_failed, 'Stale edit was accepted';

  -- Another employee's pending submission cannot be edited by this caller.
  PERFORM pg_catalog.set_config(
    'request.jwt.claims',
    pg_catalog.json_build_object('sub', v_other_employee_id::TEXT, 'role', 'authenticated')::TEXT,
    TRUE
  );
  v_res := public.submit_stock_transaction(
    v_business_id, v_warehouse_id, 'OUTWARD', v_today_ist,
    'idem-other-employee', pg_catalog.jsonb_build_array(
      pg_catalog.jsonb_build_object('commodity_id', v_commodity_id, 'entered_quantity', '1', 'entered_unit', 'KG')
    )
  );
  v_other_submission_id := (v_res->'submission'->>'id')::UUID;

  PERFORM pg_catalog.set_config(
    'request.jwt.claims',
    pg_catalog.json_build_object('sub', v_employee_id::TEXT, 'role', 'authenticated')::TEXT,
    TRUE
  );
  v_failed := FALSE;
  BEGIN
    PERFORM public.edit_stock_transaction_submission(
      v_other_submission_id,
      (v_res->'submission'->>'updated_at')::TIMESTAMPTZ,
      v_today_ist,
      pg_catalog.jsonb_build_array(
        pg_catalog.jsonb_build_object('commodity_id', v_commodity_id, 'entered_quantity', '2', 'entered_unit', 'KG')
      )
    );
  EXCEPTION WHEN SQLSTATE '42501' THEN
    v_failed := TRUE;
  END;
  ASSERT v_failed, 'Employee edited another employee''s submission';

  -- Withdrawal retains the item rows and appends complete snapshots.
  v_item_count_before := jsonb_array_length(v_res->'items');
  v_res := public.withdraw_stock_transaction_submission(v_submission_id);
  ASSERT (v_res->'submission'->>'status') = 'WITHDRAWN', 'Submission was not withdrawn';
  ASSERT jsonb_array_length(v_res->'items') = 1, 'Withdrawal removed or changed item rows';
  ASSERT v_item_count_before = 1, 'Other employee fixture unexpectedly had an invalid line count';

  SELECT * INTO v_review
  FROM public.stock_transaction_reviews
  WHERE submission_id = v_submission_id AND event_type = 'WITHDRAWN';
  ASSERT v_review.actor_user_id = v_employee_id, 'WITHDRAWN actor does not match auth.uid()';
  ASSERT (v_review.before_snapshot->'submission'->>'status') = 'PENDING_APPROVAL',
    'WITHDRAWN before snapshot is incomplete';
  ASSERT (v_review.after_snapshot->'submission'->>'status') = 'WITHDRAWN',
    'WITHDRAWN after snapshot is incomplete';
  ASSERT jsonb_array_length(v_review.before_snapshot->'items') = 1
    AND jsonb_array_length(v_review.after_snapshot->'items') = 1,
    'WITHDRAWN snapshots do not contain the item rows';

  v_failed := FALSE;
  BEGIN
    PERFORM public.edit_stock_transaction_submission(
      v_submission_id,
      (v_res->'submission'->>'updated_at')::TIMESTAMPTZ,
      v_today_ist,
      pg_catalog.jsonb_build_array(
        pg_catalog.jsonb_build_object('commodity_id', v_commodity_id, 'entered_quantity', '2', 'entered_unit', 'KG')
      )
    );
  EXCEPTION WHEN SQLSTATE '55000' THEN
    v_failed := TRUE;
  END;
  ASSERT v_failed, 'Withdrawn submission was editable';

  v_failed := FALSE;
  BEGIN
    PERFORM public.withdraw_stock_transaction_submission(v_submission_id);
  EXCEPTION WHEN SQLSTATE '55000' THEN
    v_failed := TRUE;
  END;
  ASSERT v_failed, 'Withdrawn submission was withdrawable again';

  ASSERT (SELECT pg_catalog.count(*) FROM public.stock_transaction_submission_items WHERE submission_id = v_submission_id) = 1,
    'Withdrawal deleted submission items';
  ASSERT (SELECT pg_catalog.count(*) FROM public.stock_ledger_entries WHERE business_id = v_business_id) = v_ledger_count_before,
    'Submission workflow created ledger entries';
  ASSERT (SELECT pg_catalog.count(*) FROM public.warehouse_commodity_balances WHERE business_id = v_business_id) = v_balance_count_before,
    'Submission workflow created or changed balance rows';

  RAISE NOTICE 'All employee submission RPC assertions passed; fixture changes will be rolled back.';
END
$$;

ROLLBACK;

-- ============================================================================
-- Manual concurrency checks (run in two authenticated sessions on a test DB):
-- 1. Submit/edit: Session A begins an edit RPC and pauses before commit. Session
--    B submits an edit with the old updated_at; it must wait, then fail with
--    SQLSTATE 40001 after A commits.
-- 2. Edit/withdraw: Session A edits while Session B withdraws the same pending
--    submission. The submission row lock must serialize the calls; the second
--    operation must re-check the state and either apply to the current pending
--    row or fail with SQLSTATE 55000 if withdrawal committed first.
-- 3. Duplicate idempotency: submit the same key concurrently from two sessions;
--    one row and one SUBMITTED review must remain, with the other call returning
--    idempotentReplay=true (or P0409 for a different canonical payload).
-- ============================================================================
