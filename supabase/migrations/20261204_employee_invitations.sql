-- DhaanyaOS: Atomic Employee Invitation Creation RPC
-- Creates a pending row in public.business_invitations and its SHA-256 token hash
-- in public.business_invitation_secrets inside a single PostgreSQL transaction.

CREATE OR REPLACE FUNCTION public.create_employee_invitation(
  p_business_id UUID,
  p_invited_by UUID,
  p_full_name TEXT,
  p_phone TEXT DEFAULT NULL,
  p_token_hash TEXT DEFAULT NULL,
  p_expires_at TIMESTAMPTZ DEFAULT (pg_catalog.now() + INTERVAL '7 days')
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_full_name TEXT;
  v_phone TEXT;
  v_token_hash TEXT;
  v_role TEXT;
  v_invitation_id UUID;
BEGIN
  IF p_business_id IS NULL THEN
    RAISE EXCEPTION 'business_id is required.' USING ERRCODE = '22023';
  END IF;

  IF p_invited_by IS NULL THEN
    RAISE EXCEPTION 'invited_by is required.' USING ERRCODE = '22023';
  END IF;

  v_full_name := NULLIF(pg_catalog.btrim(p_full_name), '');
  IF v_full_name IS NULL OR pg_catalog.char_length(v_full_name) < 2 OR pg_catalog.char_length(v_full_name) > 100 THEN
    RAISE EXCEPTION 'full_name must be between 2 and 100 characters.' USING ERRCODE = '22023';
  END IF;

  v_phone := NULLIF(pg_catalog.btrim(p_phone), '');

  v_token_hash := NULLIF(pg_catalog.btrim(p_token_hash), '');
  IF v_token_hash IS NULL OR pg_catalog.char_length(v_token_hash) <> 64 THEN
    RAISE EXCEPTION 'A valid 64-character SHA-256 token_hash is required.' USING ERRCODE = '22023';
  END IF;

  IF p_expires_at IS NULL OR p_expires_at <= pg_catalog.now() THEN
    RAISE EXCEPTION 'expires_at must be in the future.' USING ERRCODE = '22023';
  END IF;

  -- Defense-in-depth: confirm inviter holds an ACTIVE OWNER or ADMIN membership in this business
  SELECT UPPER(bm.role::TEXT)
  INTO v_role
  FROM public.business_memberships bm
  WHERE bm.user_id = p_invited_by
    AND bm.business_id = p_business_id
    AND UPPER(bm.status::TEXT) = 'ACTIVE'
  LIMIT 1;

  IF v_role IS NULL OR v_role NOT IN ('OWNER', 'ADMIN') THEN
    RAISE EXCEPTION 'Only ACTIVE OWNER and ADMIN members can invite employees.' USING ERRCODE = '42501';
  END IF;

  -- Prevent duplicate active pending employee invitations for the same business and phone number
  IF v_phone IS NOT NULL THEN
    IF EXISTS (
      SELECT 1
      FROM public.business_invitations bi
      WHERE bi.business_id = p_business_id
        AND bi.phone = v_phone
        AND UPPER(bi.invited_role::TEXT) = 'EMPLOYEE'
        AND UPPER(bi.status::TEXT) = 'PENDING'
        AND bi.expires_at > pg_catalog.now()
    ) THEN
      RAISE EXCEPTION 'A pending employee invitation already exists for this phone number in this business.'
        USING ERRCODE = '23505';
    END IF;
  END IF;

  -- 1. Insert pending invitation record (no membership created yet)
  INSERT INTO public.business_invitations (
    business_id,
    invited_by,
    invited_role,
    full_name,
    phone,
    status,
    expires_at,
    created_at
  )
  VALUES (
    p_business_id,
    p_invited_by,
    'EMPLOYEE',
    v_full_name,
    v_phone,
    'PENDING',
    p_expires_at,
    pg_catalog.now()
  )
  RETURNING id INTO v_invitation_id;

  -- 2. Insert hashed invitation token into secrets table (same transaction)
  INSERT INTO public.business_invitation_secrets (
    invitation_id,
    token_hash
  )
  VALUES (
    v_invitation_id,
    v_token_hash
  );

  RETURN v_invitation_id;
END;
$$;

REVOKE ALL ON FUNCTION public.create_employee_invitation(UUID, UUID, TEXT, TEXT, TEXT, TIMESTAMPTZ) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.create_employee_invitation(UUID, UUID, TEXT, TEXT, TEXT, TIMESTAMPTZ) FROM anon;
REVOKE ALL ON FUNCTION public.create_employee_invitation(UUID, UUID, TEXT, TEXT, TEXT, TIMESTAMPTZ) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.create_employee_invitation(UUID, UUID, TEXT, TEXT, TEXT, TIMESTAMPTZ) TO service_role;

NOTIFY pgrst, 'reload schema';
