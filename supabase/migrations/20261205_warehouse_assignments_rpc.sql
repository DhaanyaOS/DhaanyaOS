-- DhaanyaOS: Narrowly scoped SECURITY DEFINER RPCs for warehouse_assignments
-- Respects tenant isolation via auth.uid() without granting broad table write/read privileges.

-- 1. Read active warehouse assignments scoped to the caller's active business & role
CREATE OR REPLACE FUNCTION public.get_business_warehouse_assignments()
RETURNS TABLE (
  warehouse_id UUID,
  user_id UUID
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
#variable_conflict use_column
DECLARE
  v_caller_id UUID;
  v_membership_count INTEGER;
  v_business_id UUID;
  v_role TEXT;
BEGIN
  v_caller_id := auth.uid();
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  SELECT COUNT(*)
  INTO v_membership_count
  FROM public.business_memberships bm
  WHERE bm.user_id = v_caller_id
    AND pg_catalog.upper(bm.status::TEXT) = 'ACTIVE';

  IF v_membership_count = 0 THEN
    RAISE EXCEPTION 'No active business membership found.' USING ERRCODE = '42501';
  END IF;

  IF v_membership_count > 1 THEN
    RAISE EXCEPTION 'Multiple active business memberships found.' USING ERRCODE = '21000';
  END IF;

  SELECT bm.business_id, pg_catalog.upper(bm.role::TEXT)
  INTO v_business_id, v_role
  FROM public.business_memberships bm
  WHERE bm.user_id = v_caller_id
    AND pg_catalog.upper(bm.status::TEXT) = 'ACTIVE'
  LIMIT 1;

  IF v_role IN ('OWNER', 'ADMIN') THEN
    RETURN QUERY
    SELECT wa.warehouse_id, wa.user_id
    FROM public.warehouse_assignments wa
    WHERE wa.business_id = v_business_id
      AND pg_catalog.upper(wa.status::TEXT) = 'ACTIVE';
  ELSE
    RETURN QUERY
    SELECT wa.warehouse_id, wa.user_id
    FROM public.warehouse_assignments wa
    WHERE wa.business_id = v_business_id
      AND wa.user_id = v_caller_id
      AND pg_catalog.upper(wa.status::TEXT) = 'ACTIVE';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.get_business_warehouse_assignments() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_business_warehouse_assignments() FROM anon;
GRANT EXECUTE ON FUNCTION public.get_business_warehouse_assignments() TO authenticated;

-- 2. Atomically sync an active employee's warehouse assignments (OWNER / ADMIN only)
CREATE OR REPLACE FUNCTION public.sync_employee_warehouse_assignments(
  p_employee_user_id UUID,
  p_warehouse_ids UUID[]
)
RETURNS UUID[]
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
#variable_conflict use_column
DECLARE
  v_caller_id UUID;
  v_membership_count INTEGER;
  v_business_id UUID;
  v_caller_role TEXT;
  v_desired_ids UUID[];
  v_invalid_count INTEGER;
BEGIN
  v_caller_id := auth.uid();
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  IF p_employee_user_id IS NULL THEN
    RAISE EXCEPTION 'Employee user ID is required.' USING ERRCODE = '22023';
  END IF;

  -- Deduplicate desired warehouse IDs
  SELECT COALESCE(ARRAY(SELECT DISTINCT unnest(COALESCE(p_warehouse_ids, ARRAY[]::UUID[]))), ARRAY[]::UUID[])
  INTO v_desired_ids;

  -- Verify caller's unambiguous active OWNER/ADMIN membership
  SELECT COUNT(*)
  INTO v_membership_count
  FROM public.business_memberships bm
  WHERE bm.user_id = v_caller_id
    AND pg_catalog.upper(bm.status::TEXT) = 'ACTIVE';

  IF v_membership_count = 0 THEN
    RAISE EXCEPTION 'No active business membership found.' USING ERRCODE = '42501';
  END IF;

  IF v_membership_count > 1 THEN
    RAISE EXCEPTION 'Multiple active business memberships found.' USING ERRCODE = '21000';
  END IF;

  SELECT bm.business_id, pg_catalog.upper(bm.role::TEXT)
  INTO v_business_id, v_caller_role
  FROM public.business_memberships bm
  WHERE bm.user_id = v_caller_id
    AND pg_catalog.upper(bm.status::TEXT) = 'ACTIVE'
  LIMIT 1;

  IF v_caller_role NOT IN ('OWNER', 'ADMIN') THEN
    RAISE EXCEPTION 'Only OWNER and ADMIN members can assign warehouses.' USING ERRCODE = '42501';
  END IF;

  -- Verify target is an ACTIVE EMPLOYEE in the exact same business
  IF NOT EXISTS (
    SELECT 1
    FROM public.business_memberships bm
    WHERE bm.business_id = v_business_id
      AND bm.user_id = p_employee_user_id
      AND pg_catalog.upper(bm.role::TEXT) = 'EMPLOYEE'
      AND pg_catalog.upper(bm.status::TEXT) = 'ACTIVE'
  ) THEN
    RAISE EXCEPTION 'Active employee not found in your business.' USING ERRCODE = 'P0002';
  END IF;

  -- Verify every selected warehouse belongs to the exact same business
  IF pg_catalog.cardinality(v_desired_ids) > 0 THEN
    SELECT COUNT(*)
    INTO v_invalid_count
    FROM unnest(v_desired_ids) AS req_id
    LEFT JOIN public.warehouses w
      ON w.id = req_id AND w.business_id = v_business_id
    WHERE w.id IS NULL;

    IF v_invalid_count > 0 THEN
      RAISE EXCEPTION 'One or more selected warehouses do not belong to your business.' USING ERRCODE = '42501';
    END IF;
  END IF;

  -- Reactivate any existing inactive rows that are now selected
  UPDATE public.warehouse_assignments wa
  SET
    status = 'ACTIVE',
    assigned_by = v_caller_id
  WHERE wa.business_id = v_business_id
    AND wa.user_id = p_employee_user_id
    AND wa.warehouse_id = ANY(v_desired_ids)
    AND pg_catalog.upper(wa.status::TEXT) <> 'ACTIVE';

  -- Insert newly selected warehouses that do not already exist
  INSERT INTO public.warehouse_assignments (
    business_id,
    user_id,
    warehouse_id,
    status,
    assigned_by
  )
  SELECT
    v_business_id,
    p_employee_user_id,
    req_id,
    'ACTIVE',
    v_caller_id
  FROM unnest(v_desired_ids) AS req_id
  WHERE NOT EXISTS (
    SELECT 1
    FROM public.warehouse_assignments wa
    WHERE wa.business_id = v_business_id
      AND wa.user_id = p_employee_user_id
      AND wa.warehouse_id = req_id
  );

  -- Remove unselected assignments (immediately revokes employee access)
  DELETE FROM public.warehouse_assignments wa
  WHERE wa.business_id = v_business_id
    AND wa.user_id = p_employee_user_id
    AND NOT (wa.warehouse_id = ANY(v_desired_ids));

  RETURN v_desired_ids;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_employee_warehouse_assignments(UUID, UUID[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.sync_employee_warehouse_assignments(UUID, UUID[]) FROM anon;
GRANT EXECUTE ON FUNCTION public.sync_employee_warehouse_assignments(UUID, UUID[]) TO authenticated;

NOTIFY pgrst, 'reload schema';
