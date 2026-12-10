-- DhaanyaOS: Optional Warehouse Total Capacity
-- 1. Adds nullable total_capacity_kg NUMERIC(20, 3) column to public.warehouses
-- 2. Updates public.create_warehouse and public.update_warehouse RPCs to accept optional p_total_capacity_kg

ALTER TABLE public.warehouses
ADD COLUMN IF NOT EXISTS total_capacity_kg NUMERIC(20, 3) NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_constraint c
    JOIN pg_catalog.pg_class cls ON cls.oid = c.conrelid
    JOIN pg_catalog.pg_namespace n ON n.oid = cls.relnamespace
    WHERE n.nspname = 'public'
      AND cls.relname = 'warehouses'
      AND c.conname = 'chk_warehouses_total_capacity_positive'
  ) THEN
    ALTER TABLE public.warehouses
      ADD CONSTRAINT chk_warehouses_total_capacity_positive
      CHECK (total_capacity_kg IS NULL OR total_capacity_kg > 0);
  END IF;
END
$$;

-- Replace 5-arg create_warehouse with 6-arg version supporting optional p_total_capacity_kg
DROP FUNCTION IF EXISTS public.create_warehouse(TEXT, TEXT, TEXT, TEXT, TEXT);

CREATE OR REPLACE FUNCTION public.create_warehouse(
  p_name TEXT,
  p_address TEXT DEFAULT NULL,
  p_city TEXT DEFAULT NULL,
  p_state TEXT DEFAULT NULL,
  p_storage_focus TEXT DEFAULT NULL,
  p_total_capacity_kg NUMERIC DEFAULT NULL
)
RETURNS public.warehouses
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID;
  v_business_id UUID;
  v_role TEXT;
  v_membership_count INTEGER;
  v_next_number INTEGER;
  v_code TEXT;
  v_trimmed_name TEXT;
  v_capacity_kg NUMERIC(20, 3);
  v_created public.warehouses;
BEGIN
  v_user_id := auth.uid();
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  v_trimmed_name := NULLIF(BTRIM(p_name), '');
  IF v_trimmed_name IS NULL OR CHAR_LENGTH(v_trimmed_name) < 2 THEN
    RAISE EXCEPTION 'Warehouse name must be at least 2 characters.' USING ERRCODE = '22023';
  END IF;

  IF p_total_capacity_kg IS NOT NULL THEN
    v_capacity_kg := ROUND(p_total_capacity_kg, 3);
    IF v_capacity_kg <= 0 THEN
      RAISE EXCEPTION 'Total warehouse capacity must be greater than zero.' USING ERRCODE = '22023';
    END IF;
  ELSE
    v_capacity_kg := NULL;
  END IF;

  -- Verify unambiguous business membership
  SELECT COUNT(*)
  INTO v_membership_count
  FROM public.business_memberships bm
  WHERE bm.user_id = v_user_id;

  IF v_membership_count = 0 THEN
    RAISE EXCEPTION 'No active business membership found.' USING ERRCODE = '42501';
  END IF;

  IF v_membership_count > 1 THEN
    RAISE EXCEPTION 'Multiple active business memberships found; current business is ambiguous.' USING ERRCODE = '21000';
  END IF;

  SELECT bm.business_id, UPPER(bm.role::TEXT)
  INTO v_business_id, v_role
  FROM public.business_memberships bm
  WHERE bm.user_id = v_user_id
  LIMIT 1;

  IF v_role NOT IN ('OWNER', 'ADMIN') THEN
    RAISE EXCEPTION 'Only OWNER and ADMIN members can create warehouses.' USING ERRCODE = '42501';
  END IF;

  -- Atomically reserve next sequence number for this business
  INSERT INTO public.business_warehouse_sequences (business_id, last_number, updated_at)
  VALUES (v_business_id, 1, NOW())
  ON CONFLICT (business_id) DO UPDATE
  SET
    last_number = public.business_warehouse_sequences.last_number + 1,
    updated_at = NOW()
  RETURNING last_number INTO v_next_number;

  v_code := 'WH-' || LPAD(v_next_number::TEXT, 3, '0');

  INSERT INTO public.warehouses (
    business_id,
    warehouse_code,
    name,
    address,
    city,
    state,
    storage_focus,
    total_capacity_kg,
    status
  )
  VALUES (
    v_business_id,
    v_code,
    v_trimmed_name,
    NULLIF(BTRIM(p_address), ''),
    NULLIF(BTRIM(p_city), ''),
    NULLIF(BTRIM(p_state), ''),
    NULLIF(BTRIM(p_storage_focus), ''),
    v_capacity_kg,
    'ACTIVE'
  )
  RETURNING * INTO v_created;

  RETURN v_created;
END;
$$;

REVOKE ALL ON FUNCTION public.create_warehouse(TEXT, TEXT, TEXT, TEXT, TEXT, NUMERIC) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_warehouse(TEXT, TEXT, TEXT, TEXT, TEXT, NUMERIC) TO authenticated;

-- Replace 6-arg update_warehouse with 7-arg version supporting optional p_total_capacity_kg
DROP FUNCTION IF EXISTS public.update_warehouse(UUID, TEXT, TEXT, TEXT, TEXT, TEXT);

CREATE OR REPLACE FUNCTION public.update_warehouse(
  p_warehouse_id UUID,
  p_name TEXT,
  p_address TEXT DEFAULT NULL,
  p_city TEXT DEFAULT NULL,
  p_state TEXT DEFAULT NULL,
  p_storage_focus TEXT DEFAULT NULL,
  p_total_capacity_kg NUMERIC DEFAULT NULL
)
RETURNS public.warehouses
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID;
  v_business_id UUID;
  v_role TEXT;
  v_trimmed_name TEXT;
  v_capacity_kg NUMERIC(20, 3);
  v_updated public.warehouses;
BEGIN
  v_user_id := auth.uid();
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  IF p_warehouse_id IS NULL THEN
    RAISE EXCEPTION 'Warehouse ID is required.' USING ERRCODE = '22023';
  END IF;

  v_trimmed_name := NULLIF(BTRIM(p_name), '');
  IF v_trimmed_name IS NULL OR CHAR_LENGTH(v_trimmed_name) < 2 THEN
    RAISE EXCEPTION 'Warehouse name must be at least 2 characters.' USING ERRCODE = '22023';
  END IF;

  IF p_total_capacity_kg IS NOT NULL THEN
    v_capacity_kg := ROUND(p_total_capacity_kg, 3);
    IF v_capacity_kg <= 0 THEN
      RAISE EXCEPTION 'Total warehouse capacity must be greater than zero.' USING ERRCODE = '22023';
    END IF;
  ELSE
    v_capacity_kg := NULL;
  END IF;

  -- Look up target warehouse's business_id
  SELECT w.business_id
  INTO v_business_id
  FROM public.warehouses w
  WHERE w.id = p_warehouse_id;

  IF v_business_id IS NULL THEN
    RAISE EXCEPTION 'Warehouse not found.' USING ERRCODE = 'P0002';
  END IF;

  -- Verify user holds OWNER or ADMIN membership in that exact business
  SELECT UPPER(bm.role::TEXT)
  INTO v_role
  FROM public.business_memberships bm
  WHERE bm.user_id = v_user_id
    AND bm.business_id = v_business_id
  LIMIT 1;

  IF v_role IS NULL OR v_role NOT IN ('OWNER', 'ADMIN') THEN
    RAISE EXCEPTION 'Only OWNER and ADMIN members of this business can edit this warehouse.' USING ERRCODE = '42501';
  END IF;

  UPDATE public.warehouses
  SET
    name = v_trimmed_name,
    address = NULLIF(BTRIM(p_address), ''),
    city = NULLIF(BTRIM(p_city), ''),
    state = NULLIF(BTRIM(p_state), ''),
    storage_focus = NULLIF(BTRIM(p_storage_focus), ''),
    total_capacity_kg = v_capacity_kg,
    updated_at = NOW()
  WHERE id = p_warehouse_id
    AND business_id = v_business_id
  RETURNING * INTO v_updated;

  RETURN v_updated;
END;
$$;

REVOKE ALL ON FUNCTION public.update_warehouse(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, NUMERIC) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_warehouse(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, NUMERIC) TO authenticated;

NOTIFY pgrst, 'reload schema';
