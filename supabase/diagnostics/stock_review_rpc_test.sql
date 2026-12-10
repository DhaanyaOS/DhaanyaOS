-- ============================================================================
-- DhaanyaOS Stock Ledger - Migration 2B.2 Review RPC Test Script
-- ============================================================================
-- RUN ONLY IN AN ISOLATED, NON-PRODUCTION SUPABASE TEST DATABASE.
-- The fixture data is created inside one transaction and rolled back at end.
-- This script assumes it is run as postgres, like the existing stock tests.
-- It simulates auth.uid() with request.jwt.claims and ROLE authenticated.
-- ============================================================================

BEGIN;

DO $$
DECLARE
  v_owner_id UUID := pg_catalog.gen_random_uuid();
  v_employee_id UUID := pg_catalog.gen_random_uuid();
  v_other_employee_id UUID := pg_catalog.gen_random_uuid();

  v_business_id UUID := pg_catalog.gen_random_uuid();
  v_business_code TEXT := 'TST-' || pg_catalog.upper(
    pg_catalog.substr(pg_catalog.replace(pg_catalog.gen_random_uuid()::TEXT, '-', ''), 1, 12)
  );
  v_warehouse_id UUID := pg_catalog.gen_random_uuid();
  v_second_warehouse_id UUID := pg_catalog.gen_random_uuid();
  v_commodity_id UUID := pg_catalog.gen_random_uuid();
  v_inactive_commodity_id UUID := pg_catalog.gen_random_uuid();
  v_unassigned_commodity_id UUID := pg_catalog.gen_random_uuid();
  v_other_commodity_id UUID := pg_catalog.gen_random_uuid();
  v_mapped_source_id UUID := pg_catalog.gen_random_uuid();

  v_valid_submission_id UUID;
  v_rejection_submission_id UUID;
  v_submitter_membership_submission_id UUID;
  v_assignment_submission_id UUID;
  v_inactive_warehouse_submission_id UUID;
  v_inactive_commodity_submission_id UUID;
  v_removed_commodity_assignment_submission_id UUID;
  v_invalid_source_submission_id UUID;
  v_insufficient_outward_submission_id UUID;
  v_collision_submission_id UUID;
  v_collision_transaction_date DATE;

  v_result JSONB;
  v_items JSONB;
  v_collision_payload_hash TEXT;
  v_collision_transaction_before JSONB;
  v_collision_transaction_after JSONB;
  v_collision_entries_before JSONB;
  v_collision_entries_after JSONB;
  v_transaction_id UUID;
  v_linked_transaction_id UUID;
  v_submission_status TEXT;
  v_approved_event_count BIGINT;
  v_rejected_event_count BIGINT;
  v_restored_event_count BIGINT;
  v_transaction_count BIGINT;
  v_entry_count BIGINT;
  v_balance NUMERIC(20, 3);
  v_transaction_count_before BIGINT;
  v_entry_count_before BIGINT;
  v_balance_before NUMERIC(20, 3);
  v_failure_submission_ids UUID[] := ARRAY[]::UUID[];
  v_failure_submission_id UUID;
  v_failed BOOLEAN;
  v_sqlstate TEXT;
  v_expected_sqlstate TEXT;
  v_line_count BIGINT;
  v_quantity_total NUMERIC(18, 3);
BEGIN
  PERFORM pg_catalog.set_config(
    'request.jwt.claims',
    pg_catalog.json_build_object('sub', v_employee_id::TEXT, 'role', 'authenticated')::TEXT,
    TRUE
  );

  INSERT INTO auth.users (id, email)
  VALUES
    (v_owner_id, v_owner_id::TEXT || '@stock-review.local'),
    (v_employee_id, v_employee_id::TEXT || '@stock-review.local'),
    (v_other_employee_id, v_other_employee_id::TEXT || '@stock-review.local');

  INSERT INTO public.businesses (id, business_code, name, business_type, is_active)
  VALUES (v_business_id, v_business_code, 'Stock Review RPC Test', 'DAL_MILL', TRUE);

  INSERT INTO public.business_memberships (business_id, user_id, role, status)
  VALUES
    (v_business_id, v_owner_id, 'OWNER', 'ACTIVE'),
    (v_business_id, v_employee_id, 'EMPLOYEE', 'ACTIVE'),
    (v_business_id, v_other_employee_id, 'EMPLOYEE', 'ACTIVE');

  INSERT INTO public.warehouses (id, business_id, warehouse_code, name, status)
  VALUES
    (v_warehouse_id, v_business_id, 'WH-901', 'Review Test Warehouse', 'ACTIVE'),
    (v_second_warehouse_id, v_business_id, 'WH-902', 'Second Review Test Warehouse', 'ACTIVE');

  INSERT INTO public.business_commodities (id, business_id, name, is_active, created_by)
  VALUES
    (v_commodity_id, v_business_id, 'Review Test Commodity', TRUE, v_owner_id),
    (v_inactive_commodity_id, v_business_id, 'Review Inactive Test Commodity', TRUE, v_owner_id),
    (v_unassigned_commodity_id, v_business_id, 'Review Unassigned Test Commodity', TRUE, v_owner_id),
    (v_other_commodity_id, v_business_id, 'Review Other Test Commodity', TRUE, v_owner_id);

  INSERT INTO public.warehouse_commodities (business_id, warehouse_id, commodity_id, created_by)
  VALUES
    (v_business_id, v_warehouse_id, v_commodity_id, v_owner_id),
    (v_business_id, v_warehouse_id, v_inactive_commodity_id, v_owner_id),
    (v_business_id, v_warehouse_id, v_unassigned_commodity_id, v_owner_id),
    (v_business_id, v_warehouse_id, v_other_commodity_id, v_owner_id),
    (v_business_id, v_second_warehouse_id, v_commodity_id, v_owner_id);

  INSERT INTO public.warehouse_assignments (business_id, user_id, warehouse_id, status, assigned_by)
  VALUES
    (v_business_id, v_employee_id, v_warehouse_id, 'ACTIVE', v_owner_id),
    (v_business_id, v_employee_id, v_second_warehouse_id, 'ACTIVE', v_owner_id),
    (v_business_id, v_other_employee_id, v_warehouse_id, 'ACTIVE', v_owner_id);

  INSERT INTO public.unregistered_commodities (
    id, business_id, warehouse_id, submitted_name, submitted_by, status, resolved_commodity_id
  )
  VALUES (
    v_mapped_source_id, v_business_id, v_warehouse_id, 'Review Test Mapped Source',
    v_employee_id, 'MAPPED', v_commodity_id
  );

  EXECUTE 'SET LOCAL ROLE authenticated';

  -- Seed 1,000 KG through the existing posting RPC for deterministic balance tests.
  PERFORM pg_catalog.set_config(
    'request.jwt.claims',
    pg_catalog.json_build_object('sub', v_owner_id::TEXT, 'role', 'authenticated')::TEXT,
    TRUE
  );
  PERFORM public.post_stock_transaction(
    v_business_id,
    v_warehouse_id,
    'OPENING',
    (pg_catalog.now() AT TIME ZONE 'Asia/Kolkata')::DATE,
    'Review test opening',
    NULL,
    'review-test-opening-' || v_business_id::TEXT,
    pg_catalog.repeat('a', 64),
    pg_catalog.jsonb_build_array(
      pg_catalog.jsonb_build_object(
        'commodity_id', v_commodity_id,
        'entered_quantity', '1000',
        'entered_unit', 'KG'
      )
    )
  );

  PERFORM pg_catalog.set_config(
    'request.jwt.claims',
    pg_catalog.json_build_object('sub', v_employee_id::TEXT, 'role', 'authenticated')::TEXT,
    TRUE
  );

  -- Build valid submissions before mutating the prerequisite rows for failure cases.
  v_items := pg_catalog.jsonb_build_array(
    pg_catalog.jsonb_build_object(
      'commodity_id', v_commodity_id,
      'entered_quantity', '20',
      'entered_unit', 'KG'
    ),
    pg_catalog.jsonb_build_object(
      'commodity_id', v_commodity_id,
      'entered_quantity', '0.5',
      'entered_unit', 'QUINTAL'
    )
  );
  v_result := public.submit_stock_transaction(
    v_business_id, v_warehouse_id, 'INWARD',
    (pg_catalog.now() AT TIME ZONE 'Asia/Kolkata')::DATE,
    'review-test-valid-inward', v_items
  );
  v_valid_submission_id := (v_result->'submission'->>'id')::UUID;

  v_result := public.submit_stock_transaction(
    v_business_id, v_warehouse_id, 'INWARD',
    (pg_catalog.now() AT TIME ZONE 'Asia/Kolkata')::DATE,
    'review-test-reject-restore', pg_catalog.jsonb_build_array(
      pg_catalog.jsonb_build_object('commodity_id', v_commodity_id, 'entered_quantity', '5', 'entered_unit', 'KG')
    )
  );
  v_rejection_submission_id := (v_result->'submission'->>'id')::UUID;

  v_result := public.submit_stock_transaction(
    v_business_id, v_warehouse_id, 'INWARD',
    (pg_catalog.now() AT TIME ZONE 'Asia/Kolkata')::DATE,
    'review-test-inactive-member', pg_catalog.jsonb_build_array(
      pg_catalog.jsonb_build_object('commodity_id', v_commodity_id, 'entered_quantity', '1', 'entered_unit', 'KG')
    )
  );
  v_submitter_membership_submission_id := (v_result->'submission'->>'id')::UUID;

  v_result := public.submit_stock_transaction(
    v_business_id, v_warehouse_id, 'INWARD',
    (pg_catalog.now() AT TIME ZONE 'Asia/Kolkata')::DATE,
    'review-test-removed-assignment', pg_catalog.jsonb_build_array(
      pg_catalog.jsonb_build_object('commodity_id', v_commodity_id, 'entered_quantity', '1', 'entered_unit', 'KG')
    )
  );
  v_assignment_submission_id := (v_result->'submission'->>'id')::UUID;

  v_result := public.submit_stock_transaction(
    v_business_id, v_second_warehouse_id, 'INWARD',
    (pg_catalog.now() AT TIME ZONE 'Asia/Kolkata')::DATE,
    'review-test-inactive-warehouse', pg_catalog.jsonb_build_array(
      pg_catalog.jsonb_build_object('commodity_id', v_commodity_id, 'entered_quantity', '1', 'entered_unit', 'KG')
    )
  );
  v_inactive_warehouse_submission_id := (v_result->'submission'->>'id')::UUID;

  v_result := public.submit_stock_transaction(
    v_business_id, v_warehouse_id, 'INWARD',
    (pg_catalog.now() AT TIME ZONE 'Asia/Kolkata')::DATE,
    'review-test-inactive-commodity', pg_catalog.jsonb_build_array(
      pg_catalog.jsonb_build_object('commodity_id', v_inactive_commodity_id, 'entered_quantity', '1', 'entered_unit', 'KG')
    )
  );
  v_inactive_commodity_submission_id := (v_result->'submission'->>'id')::UUID;

  v_result := public.submit_stock_transaction(
    v_business_id, v_warehouse_id, 'INWARD',
    (pg_catalog.now() AT TIME ZONE 'Asia/Kolkata')::DATE,
    'review-test-removed-commodity-assignment', pg_catalog.jsonb_build_array(
      pg_catalog.jsonb_build_object('commodity_id', v_unassigned_commodity_id, 'entered_quantity', '1', 'entered_unit', 'KG')
    )
  );
  v_removed_commodity_assignment_submission_id := (v_result->'submission'->>'id')::UUID;

  v_result := public.submit_stock_transaction(
    v_business_id, v_warehouse_id, 'INWARD',
    (pg_catalog.now() AT TIME ZONE 'Asia/Kolkata')::DATE,
    'review-test-invalid-source', pg_catalog.jsonb_build_array(
      pg_catalog.jsonb_build_object(
        'commodity_id', v_commodity_id,
        'entered_quantity', '1',
        'entered_unit', 'KG',
        'source_unregistered_submission_id', v_mapped_source_id
      )
    )
  );
  v_invalid_source_submission_id := (v_result->'submission'->>'id')::UUID;

  v_result := public.submit_stock_transaction(
    v_business_id, v_warehouse_id, 'OUTWARD',
    (pg_catalog.now() AT TIME ZONE 'Asia/Kolkata')::DATE,
    'review-test-insufficient-outward', pg_catalog.jsonb_build_array(
      pg_catalog.jsonb_build_object('commodity_id', v_commodity_id, 'entered_quantity', '5000', 'entered_unit', 'KG')
    )
  );
  v_insufficient_outward_submission_id := (v_result->'submission'->>'id')::UUID;

  -- 1-3. Employee cannot approve/reject, and cannot restore a rejected submission.
  v_failed := FALSE;
  BEGIN
    PERFORM public.approve_stock_transaction_submission(v_valid_submission_id);
  EXCEPTION WHEN SQLSTATE '42501' THEN
    v_failed := TRUE;
  END;
  ASSERT v_failed, 'Employee unexpectedly approved a submission';

  v_failed := FALSE;
  BEGIN
    PERFORM public.reject_stock_transaction_submission(v_valid_submission_id, 'employee reject attempt');
  EXCEPTION WHEN SQLSTATE '42501' THEN
    v_failed := TRUE;
  END;
  ASSERT v_failed, 'Employee unexpectedly rejected a submission';
  ASSERT (
    SELECT s.status = 'PENDING_APPROVAL' AND s.approved_transaction_id IS NULL
    FROM public.stock_transaction_submissions s
    WHERE s.business_id = v_business_id AND s.id = v_valid_submission_id
  ), 'Unauthorized employee action changed the submission';
  ASSERT NOT EXISTS (
    SELECT 1
    FROM public.stock_transaction_reviews r
    WHERE r.business_id = v_business_id
      AND r.submission_id = v_valid_submission_id
      AND r.event_type IN ('APPROVED', 'REJECTED')
  ), 'Unauthorized employee action appended a review';

  PERFORM pg_catalog.set_config(
    'request.jwt.claims',
    pg_catalog.json_build_object('sub', v_owner_id::TEXT, 'role', 'authenticated')::TEXT,
    TRUE
  );

  -- Rejection reason validation (NULL, empty, whitespace) leaves the row pending.
  FOREACH v_items IN ARRAY ARRAY[NULL::JSONB, '""'::JSONB, '"   "'::JSONB]
  LOOP
    v_failed := FALSE;
    BEGIN
      PERFORM public.reject_stock_transaction_submission(
        v_rejection_submission_id,
        CASE WHEN v_items IS NULL THEN NULL ELSE v_items #>> '{}' END
      );
    EXCEPTION WHEN SQLSTATE '22023' THEN
      v_failed := TRUE;
    END;
    ASSERT v_failed, 'Blank rejection reason was accepted';
  END LOOP;

  v_result := public.reject_stock_transaction_submission(
    v_rejection_submission_id,
    '  Incorrect warehouse count  '
  );
  ASSERT (v_result->'submission'->>'status') = 'REJECTED', 'Rejection did not set REJECTED';
  ASSERT (v_result->'submission'->>'rejection_reason') = 'Incorrect warehouse count',
    'Rejection reason was not trimmed';

  PERFORM pg_catalog.set_config(
    'request.jwt.claims',
    pg_catalog.json_build_object('sub', v_employee_id::TEXT, 'role', 'authenticated')::TEXT,
    TRUE
  );
  v_failed := FALSE;
  BEGIN
    PERFORM public.restore_stock_transaction_submission(v_rejection_submission_id);
  EXCEPTION WHEN SQLSTATE '42501' THEN
    v_failed := TRUE;
  END;
  ASSERT v_failed, 'Employee unexpectedly restored a rejected submission';
  ASSERT (
    SELECT s.status = 'REJECTED'
    FROM public.stock_transaction_submissions s
    WHERE s.business_id = v_business_id AND s.id = v_rejection_submission_id
  ), 'Unauthorized employee restoration changed the submission';
  ASSERT NOT EXISTS (
    SELECT 1
    FROM public.stock_transaction_reviews r
    WHERE r.business_id = v_business_id
      AND r.submission_id = v_rejection_submission_id
      AND r.event_type = 'RESTORED'
  ), 'Unauthorized employee restoration appended a review';

  PERFORM pg_catalog.set_config(
    'request.jwt.claims',
    pg_catalog.json_build_object('sub', v_owner_id::TEXT, 'role', 'authenticated')::TEXT,
    TRUE
  );
  v_result := public.restore_stock_transaction_submission(v_rejection_submission_id);
  ASSERT (v_result->'submission'->>'status') = 'PENDING_APPROVAL', 'Restore did not return to PENDING_APPROVAL';
  ASSERT v_result->'submission'->>'rejection_reason' IS NULL, 'Restore did not clear rejection_reason';
  ASSERT (
    SELECT pg_catalog.count(*)
    FROM public.stock_transaction_reviews r
    WHERE r.submission_id = v_rejection_submission_id AND r.event_type = 'REJECTED'
  ) = 1, 'Expected exactly one REJECTED review';
  ASSERT (
    SELECT pg_catalog.count(*)
    FROM public.stock_transaction_reviews r
    WHERE r.submission_id = v_rejection_submission_id AND r.event_type = 'RESTORED'
  ) = 1, 'Expected exactly one RESTORED review';
  ASSERT (
    SELECT pg_catalog.count(*)
    FROM public.stock_transactions st
    WHERE st.business_id = v_business_id
  ) = 1, 'Reject/restore changed transaction count';
  ASSERT (
    SELECT pg_catalog.count(*)
    FROM public.stock_ledger_entries le
    WHERE le.business_id = v_business_id
  ) = 1, 'Reject/restore changed ledger entry count';
  SELECT b.available_quantity_kg INTO v_balance
  FROM public.warehouse_commodity_balances b
  WHERE b.business_id = v_business_id
    AND b.warehouse_id = v_warehouse_id
    AND b.commodity_id = v_commodity_id;
  ASSERT v_balance = 1000.000, 'Reject/restore changed the balance';

  -- 4-9. Approval posts exactly once, links the returned transaction and audits snapshots.
  SELECT pg_catalog.count(*) INTO v_transaction_count_before
  FROM public.stock_transactions st WHERE st.business_id = v_business_id;
  SELECT pg_catalog.count(*) INTO v_entry_count_before
  FROM public.stock_ledger_entries le WHERE le.business_id = v_business_id;

  v_result := public.approve_stock_transaction_submission(v_valid_submission_id);
  ASSERT (v_result->'submission'->>'status') = 'APPROVED', 'Approval did not set APPROVED';
  ASSERT (v_result->'transaction'->>'transaction_type') = 'INWARD', 'Approval returned wrong transaction type';
  ASSERT (v_result->'transaction'->>'status') = 'POSTED', 'Approval transaction is not POSTED';
  v_transaction_id := (v_result->'transaction'->>'id')::UUID;
  ASSERT (v_result->'submission'->>'approved_transaction_id')::UUID = v_transaction_id,
    'Submission did not link to the returned transaction';

  ASSERT (
    SELECT pg_catalog.count(*)
    FROM public.stock_transactions st
    WHERE st.business_id = v_business_id
  ) = v_transaction_count_before + 1, 'Approval did not create exactly one stock transaction';
  SELECT pg_catalog.count(*) INTO v_line_count
  FROM public.stock_ledger_entries le
  WHERE le.business_id = v_business_id AND le.transaction_id = v_transaction_id;
  ASSERT v_line_count = 2, 'Approval did not create the expected two ledger entries';
  SELECT pg_catalog.sum(le.quantity_kg) INTO v_quantity_total
  FROM public.stock_ledger_entries le
  WHERE le.business_id = v_business_id AND le.transaction_id = v_transaction_id;
  ASSERT v_quantity_total = 70.000, 'Approval posted an incorrect normalized quantity';
  ASSERT (
    SELECT pg_catalog.count(*)
    FROM public.stock_ledger_entries le
    WHERE le.business_id = v_business_id
      AND le.transaction_id = v_transaction_id
      AND le.entry_type = 'INWARD'
      AND le.direction = 1
  ) = 2, 'Approval created incorrect INWARD ledger rows';
  ASSERT (
    SELECT pg_catalog.count(*)
    FROM public.stock_ledger_entries le
    WHERE le.business_id = v_business_id
  ) = v_entry_count_before + 2, 'Approval changed an unexpected number of ledger entries';
  SELECT b.available_quantity_kg INTO v_balance
  FROM public.warehouse_commodity_balances b
  WHERE b.business_id = v_business_id
    AND b.warehouse_id = v_warehouse_id
    AND b.commodity_id = v_commodity_id;
  ASSERT v_balance = 1070.000, 'Approval did not update the balance correctly';

  ASSERT (
    SELECT pg_catalog.count(*)
    FROM public.stock_transaction_reviews r
    WHERE r.submission_id = v_valid_submission_id AND r.event_type = 'APPROVED'
  ) = 1, 'Approval did not create exactly one APPROVED review';
  ASSERT (
    SELECT r.actor_user_id = v_owner_id
       AND r.before_snapshot->'submission'->>'status' = 'PENDING_APPROVAL'
       AND r.after_snapshot->'submission'->>'status' = 'APPROVED'
       AND pg_catalog.jsonb_array_length(r.before_snapshot->'items') = 2
       AND pg_catalog.jsonb_array_length(r.after_snapshot->'items') = 2
    FROM public.stock_transaction_reviews r
    WHERE r.submission_id = v_valid_submission_id AND r.event_type = 'APPROVED'
  ), 'APPROVED audit actor or snapshots are incorrect';

  SELECT pg_catalog.count(*) INTO v_transaction_count_before
  FROM public.stock_transactions st WHERE st.business_id = v_business_id;
  SELECT pg_catalog.count(*) INTO v_entry_count_before
  FROM public.stock_ledger_entries le WHERE le.business_id = v_business_id;
  v_result := public.approve_stock_transaction_submission(v_valid_submission_id);
  ASSERT (v_result->>'idempotentReplay')::BOOLEAN, 'Repeated approval was not reported as replay';
  ASSERT (v_result->'transaction'->>'id')::UUID = v_transaction_id,
    'Repeated approval returned a different transaction';
  ASSERT (
    SELECT pg_catalog.count(*) FROM public.stock_transactions st WHERE st.business_id = v_business_id
  ) = v_transaction_count_before, 'Repeated approval duplicated a transaction';
  ASSERT (
    SELECT pg_catalog.count(*) FROM public.stock_ledger_entries le WHERE le.business_id = v_business_id
  ) = v_entry_count_before, 'Repeated approval duplicated ledger entries';
  ASSERT (
    SELECT pg_catalog.count(*) FROM public.stock_transaction_reviews r
    WHERE r.submission_id = v_valid_submission_id AND r.event_type = 'APPROVED'
  ) = 1, 'Repeated approval appended another APPROVED event';

  -- 14. A restored request can subsequently be approved.
  v_transaction_count_before := (SELECT pg_catalog.count(*) FROM public.stock_transactions st WHERE st.business_id = v_business_id);
  v_result := public.approve_stock_transaction_submission(v_rejection_submission_id);
  ASSERT (v_result->'submission'->>'status') = 'APPROVED', 'Restored submission could not be approved';
  ASSERT (
    SELECT pg_catalog.count(*) FROM public.stock_transactions st WHERE st.business_id = v_business_id
  ) = v_transaction_count_before + 1, 'Approval after restoration did not post exactly once';
  ASSERT (
    SELECT pg_catalog.count(*) FROM public.stock_transaction_reviews r
    WHERE r.submission_id = v_rejection_submission_id AND r.event_type = 'APPROVED'
  ) = 1, 'Approval after restoration did not append its approval event';

  -- A pre-existing transaction under the exact approval key must not be linked
  -- to a pending submission when its valid line items differ from that request.
  PERFORM pg_catalog.set_config(
    'request.jwt.claims',
    pg_catalog.json_build_object('sub', v_employee_id::TEXT, 'role', 'authenticated')::TEXT,
    TRUE
  );
  v_result := public.submit_stock_transaction(
    v_business_id,
    v_warehouse_id,
    'INWARD',
    (pg_catalog.now() AT TIME ZONE 'Asia/Kolkata')::DATE,
    'review-test-idempotency-replay-collision',
    pg_catalog.jsonb_build_array(
      pg_catalog.jsonb_build_object('commodity_id', v_commodity_id, 'entered_quantity', '10', 'entered_unit', 'KG')
    ),
    NULL,
    'Replay collision reference',
    'Pending request payload'
  );
  v_collision_submission_id := (v_result->'submission'->>'id')::UUID;
  v_collision_payload_hash := v_result->'submission'->>'request_payload_hash';
  v_collision_transaction_date := (v_result->'submission'->>'transaction_date')::DATE;

  PERFORM pg_catalog.set_config(
    'request.jwt.claims',
    pg_catalog.json_build_object('sub', v_owner_id::TEXT, 'role', 'authenticated')::TEXT,
    TRUE
  );
  v_result := public.post_stock_transaction(
    v_business_id,
    v_warehouse_id,
    'INWARD',
    v_collision_transaction_date,
    'Replay collision reference',
    'Pending request payload',
    'submission-approval:' || v_collision_submission_id::TEXT,
    v_collision_payload_hash,
    pg_catalog.jsonb_build_array(
      pg_catalog.jsonb_build_object('commodity_id', v_commodity_id, 'entered_quantity', '2', 'entered_unit', 'KG')
    )
  );
  ASSERT (v_result->>'idempotentReplay')::BOOLEAN = FALSE,
    'Collision fixture transaction unexpectedly replayed';
  v_transaction_id := (v_result->'transaction'->>'id')::UUID;
  v_collision_transaction_before := v_result->'transaction';
  v_collision_entries_before := v_result->'entries';
  SELECT pg_catalog.count(*) INTO v_transaction_count_before
  FROM public.stock_transactions st
  WHERE st.business_id = v_business_id;
  SELECT pg_catalog.count(*) INTO v_entry_count_before
  FROM public.stock_ledger_entries le
  WHERE le.business_id = v_business_id;
  SELECT b.available_quantity_kg INTO v_balance_before
  FROM public.warehouse_commodity_balances b
  WHERE b.business_id = v_business_id
    AND b.warehouse_id = v_warehouse_id
    AND b.commodity_id = v_commodity_id;

  v_failed := FALSE;
  BEGIN
    PERFORM public.approve_stock_transaction_submission(v_collision_submission_id);
  EXCEPTION WHEN SQLSTATE 'P0409' THEN
    v_failed := TRUE;
  END;
  ASSERT v_failed, 'Approval accepted an existing transaction with different items';
  ASSERT (
    SELECT s.status = 'PENDING_APPROVAL' AND s.approved_transaction_id IS NULL
    FROM public.stock_transaction_submissions s
    WHERE s.business_id = v_business_id AND s.id = v_collision_submission_id
  ), 'Replay collision changed or linked the pending submission';
  ASSERT NOT EXISTS (
    SELECT 1
    FROM public.stock_transaction_reviews r
    WHERE r.business_id = v_business_id
      AND r.submission_id = v_collision_submission_id
      AND r.event_type = 'APPROVED'
  ), 'Replay collision appended an APPROVED audit event';

  SELECT pg_catalog.to_jsonb(st)
  INTO v_collision_transaction_after
  FROM public.stock_transactions st
  WHERE st.business_id = v_business_id AND st.id = v_transaction_id;
  SELECT COALESCE(
    pg_catalog.jsonb_agg(pg_catalog.to_jsonb(le) ORDER BY le.commodity_id ASC, le.id ASC),
    '[]'::JSONB
  )
  INTO v_collision_entries_after
  FROM public.stock_ledger_entries le
  WHERE le.business_id = v_business_id AND le.transaction_id = v_transaction_id;
  ASSERT v_collision_transaction_after = v_collision_transaction_before,
    'Replay collision modified the pre-existing transaction';
  ASSERT v_collision_entries_after = v_collision_entries_before,
    'Replay collision modified the pre-existing ledger entries';
  ASSERT (
    SELECT pg_catalog.count(*) FROM public.stock_transactions st
    WHERE st.business_id = v_business_id
  ) = v_transaction_count_before, 'Replay collision created another transaction';
  ASSERT (
    SELECT pg_catalog.count(*) FROM public.stock_ledger_entries le
    WHERE le.business_id = v_business_id
  ) = v_entry_count_before, 'Replay collision created additional ledger entries';
  ASSERT (
    SELECT b.available_quantity_kg
    FROM public.warehouse_commodity_balances b
    WHERE b.business_id = v_business_id
      AND b.warehouse_id = v_warehouse_id
      AND b.commodity_id = v_commodity_id
  ) = v_balance_before, 'Replay collision changed the balance';

  -- Capture ledger state before all validation-failure cases.
  SELECT pg_catalog.count(*) INTO v_transaction_count_before
  FROM public.stock_transactions st WHERE st.business_id = v_business_id;
  SELECT pg_catalog.count(*) INTO v_entry_count_before
  FROM public.stock_ledger_entries le WHERE le.business_id = v_business_id;
  SELECT b.available_quantity_kg INTO v_balance_before
  FROM public.warehouse_commodity_balances b
  WHERE b.business_id = v_business_id
    AND b.warehouse_id = v_warehouse_id
    AND b.commodity_id = v_commodity_id;

  -- 15. Revoked submitter membership blocks approval.
  EXECUTE 'RESET ROLE';
  UPDATE public.business_memberships bm
  SET status = 'REVOKED'
  WHERE bm.business_id = v_business_id AND bm.user_id = v_employee_id;
  EXECUTE 'SET LOCAL ROLE authenticated';
  v_failed := FALSE;
  BEGIN
    PERFORM public.approve_stock_transaction_submission(v_submitter_membership_submission_id);
  EXCEPTION WHEN SQLSTATE '42501' THEN
    v_failed := TRUE;
  END;
  ASSERT v_failed, 'Approval succeeded with revoked submitter membership';
  v_failure_submission_ids := pg_catalog.array_append(v_failure_submission_ids, v_submitter_membership_submission_id);
  EXECUTE 'RESET ROLE';
  UPDATE public.business_memberships bm
  SET status = 'ACTIVE'
  WHERE bm.business_id = v_business_id AND bm.user_id = v_employee_id;
  EXECUTE 'SET LOCAL ROLE authenticated';

  -- 16. Removed warehouse assignment blocks approval.
  EXECUTE 'RESET ROLE';
  DELETE FROM public.warehouse_assignments wa
  WHERE wa.business_id = v_business_id
    AND wa.user_id = v_employee_id
    AND wa.warehouse_id = v_warehouse_id;
  EXECUTE 'SET LOCAL ROLE authenticated';
  v_failed := FALSE;
  BEGIN
    PERFORM public.approve_stock_transaction_submission(v_assignment_submission_id);
  EXCEPTION WHEN SQLSTATE '42501' THEN
    v_failed := TRUE;
  END;
  ASSERT v_failed, 'Approval succeeded after submitter warehouse assignment was removed';
  v_failure_submission_ids := pg_catalog.array_append(v_failure_submission_ids, v_assignment_submission_id);
  EXECUTE 'RESET ROLE';
  INSERT INTO public.warehouse_assignments (business_id, user_id, warehouse_id, status, assigned_by)
  VALUES (v_business_id, v_employee_id, v_warehouse_id, 'ACTIVE', v_owner_id);
  EXECUTE 'SET LOCAL ROLE authenticated';

  -- 17. Inactive warehouse blocks approval.
  EXECUTE 'RESET ROLE';
  UPDATE public.warehouses w SET status = 'INACTIVE'
  WHERE w.business_id = v_business_id AND w.id = v_second_warehouse_id;
  EXECUTE 'SET LOCAL ROLE authenticated';
  v_failed := FALSE;
  BEGIN
    PERFORM public.approve_stock_transaction_submission(v_inactive_warehouse_submission_id);
  EXCEPTION WHEN SQLSTATE '22023' THEN
    v_failed := TRUE;
  END;
  ASSERT v_failed, 'Approval succeeded for an inactive warehouse';
  v_failure_submission_ids := pg_catalog.array_append(v_failure_submission_ids, v_inactive_warehouse_submission_id);
  EXECUTE 'RESET ROLE';
  UPDATE public.warehouses w SET status = 'ACTIVE'
  WHERE w.business_id = v_business_id AND w.id = v_second_warehouse_id;
  EXECUTE 'SET LOCAL ROLE authenticated';

  -- 18a. Inactive commodity blocks approval.
  EXECUTE 'RESET ROLE';
  UPDATE public.business_commodities bc SET is_active = FALSE
  WHERE bc.business_id = v_business_id AND bc.id = v_inactive_commodity_id;
  EXECUTE 'SET LOCAL ROLE authenticated';
  v_failed := FALSE;
  BEGIN
    PERFORM public.approve_stock_transaction_submission(v_inactive_commodity_submission_id);
  EXCEPTION WHEN SQLSTATE '22023' THEN
    v_failed := TRUE;
  END;
  ASSERT v_failed, 'Approval succeeded with an inactive commodity';
  v_failure_submission_ids := pg_catalog.array_append(v_failure_submission_ids, v_inactive_commodity_submission_id);
  EXECUTE 'RESET ROLE';
  UPDATE public.business_commodities bc SET is_active = TRUE
  WHERE bc.business_id = v_business_id AND bc.id = v_inactive_commodity_id;
  EXECUTE 'SET LOCAL ROLE authenticated';

  -- 18b. Removed commodity assignment blocks approval.
  EXECUTE 'RESET ROLE';
  DELETE FROM public.warehouse_commodities wc
  WHERE wc.business_id = v_business_id
    AND wc.warehouse_id = v_warehouse_id
    AND wc.commodity_id = v_unassigned_commodity_id;
  EXECUTE 'SET LOCAL ROLE authenticated';
  v_failed := FALSE;
  BEGIN
    PERFORM public.approve_stock_transaction_submission(v_removed_commodity_assignment_submission_id);
  EXCEPTION WHEN SQLSTATE '22023' THEN
    v_failed := TRUE;
  END;
  ASSERT v_failed, 'Approval succeeded after warehouse commodity assignment was removed';
  v_failure_submission_ids := pg_catalog.array_append(v_failure_submission_ids, v_removed_commodity_assignment_submission_id);
  EXECUTE 'RESET ROLE';
  INSERT INTO public.warehouse_commodities (business_id, warehouse_id, commodity_id, created_by)
  VALUES (v_business_id, v_warehouse_id, v_unassigned_commodity_id, v_owner_id);
  EXECUTE 'SET LOCAL ROLE authenticated';

  -- 19. A source no longer mapped to the submitted commodity blocks approval.
  EXECUTE 'RESET ROLE';
  UPDATE public.unregistered_commodities uc
  SET resolved_commodity_id = v_other_commodity_id
  WHERE uc.business_id = v_business_id AND uc.id = v_mapped_source_id;
  EXECUTE 'SET LOCAL ROLE authenticated';
  v_failed := FALSE;
  BEGIN
    PERFORM public.approve_stock_transaction_submission(v_invalid_source_submission_id);
  EXCEPTION WHEN SQLSTATE '22023' THEN
    v_failed := TRUE;
  END;
  ASSERT v_failed, 'Approval succeeded with an invalid mapped source';
  v_failure_submission_ids := pg_catalog.array_append(v_failure_submission_ids, v_invalid_source_submission_id);
  EXECUTE 'RESET ROLE';
  UPDATE public.unregistered_commodities uc
  SET resolved_commodity_id = v_commodity_id
  WHERE uc.business_id = v_business_id AND uc.id = v_mapped_source_id;
  EXECUTE 'SET LOCAL ROLE authenticated';

  -- 20. Insufficient OUTWARD stock raises P0422 and rolls back all posting writes.
  v_failed := FALSE;
  v_sqlstate := NULL;
  BEGIN
    PERFORM public.approve_stock_transaction_submission(v_insufficient_outward_submission_id);
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
    v_failed := TRUE;
  END;
  ASSERT v_failed AND v_sqlstate = 'P0422',
    'Insufficient OUTWARD approval did not raise P0422';
  v_failure_submission_ids := pg_catalog.array_append(v_failure_submission_ids, v_insufficient_outward_submission_id);

  -- 21. Every failed approval remains pending and leaves no partial transaction,
  -- entries, balance movement, or APPROVED audit event.
  FOREACH v_failure_submission_id IN ARRAY v_failure_submission_ids
  LOOP
    SELECT s.status, s.approved_transaction_id
    INTO v_submission_status, v_linked_transaction_id
    FROM public.stock_transaction_submissions s
    WHERE s.business_id = v_business_id AND s.id = v_failure_submission_id;

    ASSERT v_submission_status = 'PENDING_APPROVAL',
      'Failed approval changed the submission state';
    ASSERT v_linked_transaction_id IS NULL,
      'Failed approval linked a transaction';
    ASSERT NOT EXISTS (
      SELECT 1
      FROM public.stock_transaction_reviews r
      WHERE r.business_id = v_business_id
        AND r.submission_id = v_failure_submission_id
        AND r.event_type = 'APPROVED'
    ), 'Failed approval left an APPROVED audit event';
    ASSERT NOT EXISTS (
      SELECT 1
      FROM public.stock_transactions st
      WHERE st.business_id = v_business_id
        AND st.created_by = v_owner_id
        AND st.idempotency_key = 'submission-approval:' || v_failure_submission_id::TEXT
    ), 'Failed approval left its idempotent stock transaction';
  END LOOP;

  SELECT pg_catalog.count(*) INTO v_transaction_count
  FROM public.stock_transactions st WHERE st.business_id = v_business_id;
  SELECT pg_catalog.count(*) INTO v_entry_count
  FROM public.stock_ledger_entries le WHERE le.business_id = v_business_id;
  SELECT b.available_quantity_kg INTO v_balance
  FROM public.warehouse_commodity_balances b
  WHERE b.business_id = v_business_id
    AND b.warehouse_id = v_warehouse_id
    AND b.commodity_id = v_commodity_id;

  ASSERT v_transaction_count = v_transaction_count_before,
    'Failed approvals left partial stock transactions';
  ASSERT v_entry_count = v_entry_count_before,
    'Failed approvals left partial ledger entries';
  ASSERT v_balance = v_balance_before,
    'Failed approvals changed balances';

  -- Audit snapshots for reject and restore are complete and capture both states.
  ASSERT (
    SELECT r.actor_user_id = v_owner_id
       AND r.before_snapshot->'submission'->>'status' = 'PENDING_APPROVAL'
       AND r.after_snapshot->'submission'->>'status' = 'REJECTED'
       AND r.reason = 'Incorrect warehouse count'
       AND pg_catalog.jsonb_array_length(r.before_snapshot->'items') = 1
       AND pg_catalog.jsonb_array_length(r.after_snapshot->'items') = 1
    FROM public.stock_transaction_reviews r
    WHERE r.submission_id = v_rejection_submission_id AND r.event_type = 'REJECTED'
  ), 'REJECTED review snapshots or actor are incorrect';
  ASSERT (
    SELECT r.actor_user_id = v_owner_id
       AND r.before_snapshot->'submission'->>'status' = 'REJECTED'
       AND r.after_snapshot->'submission'->>'status' = 'PENDING_APPROVAL'
       AND pg_catalog.jsonb_array_length(r.before_snapshot->'items') = 1
       AND pg_catalog.jsonb_array_length(r.after_snapshot->'items') = 1
    FROM public.stock_transaction_reviews r
    WHERE r.submission_id = v_rejection_submission_id AND r.event_type = 'RESTORED'
  ), 'RESTORED review snapshots or actor are incorrect';

  RAISE NOTICE 'All stock review RPC assertions passed; test fixtures will be rolled back.';
END
$$;

ROLLBACK;

-- ============================================================================
-- Real concurrent-session tests are deferred to an isolated development DB.
-- The submission FOR UPDATE lock should serialize approval against edit,
-- withdrawal, rejection, and restoration; no concurrency test is claimed here.
-- ============================================================================
