-- Read-only, transaction-level history retrieval for owner warehouse details.
-- This RPC uses the live metadata columns already confirmed on stock_transactions:
-- vehicle_number, sender_name, receiver_name. It does not alter stock lifecycle objects.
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

REVOKE ALL ON FUNCTION public.get_warehouse_stock_history(UUID, UUID, UUID, UUID, DATE, DATE, TEXT, TEXT, TEXT, INTEGER, INTEGER, TIMESTAMPTZ) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_warehouse_stock_history(UUID, UUID, UUID, UUID, DATE, DATE, TEXT, TEXT, TEXT, INTEGER, INTEGER, TIMESTAMPTZ) FROM anon;
GRANT EXECUTE ON FUNCTION public.get_warehouse_stock_history(UUID, UUID, UUID, UUID, DATE, DATE, TEXT, TEXT, TEXT, INTEGER, INTEGER, TIMESTAMPTZ) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_warehouse_stock_history_actors(
  p_business_id UUID,
  p_warehouse_id UUID
)
RETURNS TABLE(actor_user_id UUID, actor_role TEXT)
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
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

  RETURN QUERY
  SELECT DISTINCT actor_rows.actor_user_id, actor_rows.actor_role
  FROM (
    SELECT
      COALESCE(sub.submitted_by, tx.created_by) AS actor_user_id,
      CASE WHEN sub.submitted_by IS NOT NULL THEN 'EMPLOYEE' ELSE 'OWNER_ADMIN' END AS actor_role
    FROM public.stock_transactions tx
    LEFT JOIN public.stock_transaction_submissions sub
      ON sub.business_id = tx.business_id
      AND sub.approved_transaction_id = tx.id
      AND sub.status = 'APPROVED'
    WHERE tx.business_id = p_business_id
      AND tx.warehouse_id = p_warehouse_id
      AND tx.status IN ('POSTED', 'REVERSED')
  ) AS actor_rows
  ORDER BY actor_rows.actor_role, actor_rows.actor_user_id;
END;
$$;

REVOKE ALL ON FUNCTION public.get_warehouse_stock_history_actors(UUID, UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_warehouse_stock_history_actors(UUID, UUID) FROM anon;
GRANT EXECUTE ON FUNCTION public.get_warehouse_stock_history_actors(UUID, UUID) TO authenticated;
