-- DhaanyaOS: Atomic Review RPC for Unregistered Commodity Submissions
-- Supports: MAP_EXISTING, CREATE_AND_ASSIGN, REJECT
-- Enforces single-review atomicity via FOR UPDATE row lock and single transaction.

CREATE OR REPLACE FUNCTION public.review_unregistered_commodity(
  p_submission_id UUID,
  p_business_id UUID,
  p_reviewer_id UUID,
  p_action TEXT,
  p_commodity_id UUID DEFAULT NULL,
  p_new_commodity_name TEXT DEFAULT NULL,
  p_review_note TEXT DEFAULT NULL
)
RETURNS public.unregistered_commodities
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_role TEXT;
  v_sub public.unregistered_commodities;
  v_action TEXT;
  v_target_commodity_id UUID;
  v_commodity_active BOOLEAN;
  v_new_name TEXT;
  v_note TEXT;
  v_updated public.unregistered_commodities;
BEGIN
  IF p_submission_id IS NULL OR p_business_id IS NULL OR p_reviewer_id IS NULL THEN
    RAISE EXCEPTION 'submission_id, business_id, and reviewer_id are required.' USING ERRCODE = '22023';
  END IF;

  v_action := pg_catalog.upper(pg_catalog.btrim(COALESCE(p_action, '')));
  IF v_action NOT IN ('MAP_EXISTING', 'CREATE_AND_ASSIGN', 'REJECT') THEN
    RAISE EXCEPTION 'Invalid review action. Must be MAP_EXISTING, CREATE_AND_ASSIGN, or REJECT.'
      USING ERRCODE = '22023';
  END IF;

  v_note := NULLIF(pg_catalog.btrim(p_review_note), '');

  -- 1. Verify reviewer holds an ACTIVE OWNER or ADMIN membership in this business
  SELECT pg_catalog.upper(bm.role::TEXT)
  INTO v_role
  FROM public.business_memberships bm
  WHERE bm.business_id = p_business_id
    AND bm.user_id = p_reviewer_id
    AND pg_catalog.upper(bm.status::TEXT) = 'ACTIVE'
  LIMIT 1;

  IF v_role IS NULL OR v_role NOT IN ('OWNER', 'ADMIN') THEN
    RAISE EXCEPTION 'Only ACTIVE OWNER and ADMIN members can review commodity submissions.'
      USING ERRCODE = '42501';
  END IF;

  -- 2. Lock submission row within the business to prevent concurrent or duplicate reviews
  SELECT uc.*
  INTO v_sub
  FROM public.unregistered_commodities uc
  WHERE uc.id = p_submission_id
    AND uc.business_id = p_business_id
  FOR UPDATE;

  IF v_sub.id IS NULL THEN
    RAISE EXCEPTION 'Commodity submission not found in your business.' USING ERRCODE = 'P0002';
  END IF;

  IF pg_catalog.upper(v_sub.status::TEXT) <> 'PENDING' THEN
    RAISE EXCEPTION 'This submission has already been reviewed.' USING ERRCODE = '23505';
  END IF;

    -- Verify the submission warehouse is still active
  IF NOT EXISTS (
    SELECT 1
    FROM public.warehouses w
    WHERE w.id = v_sub.warehouse_id
      AND w.business_id = p_business_id
      AND pg_catalog.upper(w.status::TEXT) = 'ACTIVE'
    FOR SHARE
  ) THEN
    RAISE EXCEPTION 'The submission warehouse is no longer active.'
      USING ERRCODE = '22023';
  END IF;

  -- 3. Execute atomic review action
  IF v_action = 'MAP_EXISTING' THEN
    IF p_commodity_id IS NULL THEN
      RAISE EXCEPTION 'commodity_id is required when mapping to an existing commodity.'
        USING ERRCODE = '22023';
    END IF;

    SELECT bc.id, bc.is_active
    INTO v_target_commodity_id, v_commodity_active
    FROM public.business_commodities bc
    WHERE bc.id = p_commodity_id
      AND bc.business_id = p_business_id
    FOR SHARE;

    IF v_target_commodity_id IS NULL THEN
      RAISE EXCEPTION 'Selected commodity does not belong to your business.' USING ERRCODE = '42501';
    END IF;

    IF NOT COALESCE(v_commodity_active, FALSE) THEN
      RAISE EXCEPTION 'Inactive commodities cannot be assigned to a warehouse.' USING ERRCODE = '22023';
    END IF;

    INSERT INTO public.warehouse_commodities (
      business_id,
      warehouse_id,
      commodity_id,
      created_by
    )
    VALUES (
      p_business_id,
      v_sub.warehouse_id,
      v_target_commodity_id,
      p_reviewer_id
    )
    ON CONFLICT (business_id, warehouse_id, commodity_id) DO NOTHING;

    UPDATE public.unregistered_commodities
    SET
      status = 'MAPPED',
      resolved_commodity_id = v_target_commodity_id,
      reviewed_by = p_reviewer_id,
      reviewed_at = pg_catalog.now(),
      review_note = v_note
    WHERE id = v_sub.id
      AND business_id = p_business_id
    RETURNING * INTO v_updated;

  ELSIF v_action = 'CREATE_AND_ASSIGN' THEN
    v_new_name := NULLIF(pg_catalog.btrim(COALESCE(p_new_commodity_name, v_sub.submitted_name)), '');
    IF v_new_name IS NULL THEN
      RAISE EXCEPTION 'Commodity name cannot be empty.' USING ERRCODE = '22023';
    END IF;

    IF EXISTS (
      SELECT 1
      FROM public.business_commodities bc
      WHERE bc.business_id = p_business_id
        AND pg_catalog.lower(pg_catalog.btrim(bc.name)) = pg_catalog.lower(v_new_name)
    ) THEN
      RAISE EXCEPTION 'A commodity with this name already exists in your business catalogue. Map to the existing commodity instead.'
        USING ERRCODE = '23505';
    END IF;

    INSERT INTO public.business_commodities (
      business_id,
      name,
      is_active,
      created_by
    )
    VALUES (
      p_business_id,
      v_new_name,
      TRUE,
      p_reviewer_id
    )
    RETURNING id INTO v_target_commodity_id;

    INSERT INTO public.warehouse_commodities (
      business_id,
      warehouse_id,
      commodity_id,
      created_by
    )
    VALUES (
      p_business_id,
      v_sub.warehouse_id,
      v_target_commodity_id,
      p_reviewer_id
    )
    ON CONFLICT (business_id, warehouse_id, commodity_id) DO NOTHING;

    UPDATE public.unregistered_commodities
    SET
      status = 'MAPPED',
      resolved_commodity_id = v_target_commodity_id,
      reviewed_by = p_reviewer_id,
      reviewed_at = pg_catalog.now(),
      review_note = v_note
    WHERE id = v_sub.id
      AND business_id = p_business_id
    RETURNING * INTO v_updated;

  ELSE
    -- REJECT
    UPDATE public.unregistered_commodities
    SET
      status = 'REJECTED',
      resolved_commodity_id = NULL,
      reviewed_by = p_reviewer_id,
      reviewed_at = pg_catalog.now(),
      review_note = v_note
    WHERE id = v_sub.id
      AND business_id = p_business_id
    RETURNING * INTO v_updated;
  END IF;

  RETURN v_updated;
END;
$$;

REVOKE ALL ON FUNCTION public.review_unregistered_commodity(UUID, UUID, UUID, TEXT, UUID, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.review_unregistered_commodity(UUID, UUID, UUID, TEXT, UUID, TEXT, TEXT) FROM anon;
REVOKE ALL ON FUNCTION public.review_unregistered_commodity(UUID, UUID, UUID, TEXT, UUID, TEXT, TEXT) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.review_unregistered_commodity(UUID, UUID, UUID, TEXT, UUID, TEXT, TEXT) TO service_role;

NOTIFY pgrst, 'reload schema';
