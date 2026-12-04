-- DhaanyaOS: Atomic Employee Invitation Acceptance & Employee Code Sequence
-- 1. Per-business atomic sequence for EMP-001, EMP-002, ...
-- 2. SECURITY DEFINER RPC public.accept_employee_invitation(...) executable only by service_role

CREATE TABLE IF NOT EXISTS public.business_employee_sequences (
  business_id UUID PRIMARY KEY REFERENCES public.businesses(id) ON DELETE CASCADE,
  last_number INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.business_employee_sequences ENABLE ROW LEVEL SECURITY;

-- Backfill sequence state if any employee_code values already exist
INSERT INTO public.business_employee_sequences (business_id, last_number)
SELECT
  bm.business_id,
  COALESCE(
    MAX(
      CASE
        WHEN bm.employee_code ~ '^EMP-[0-9]+$'
        THEN SUBSTRING(bm.employee_code FROM '^EMP-([0-9]+)$')::INTEGER
        ELSE 0
      END
    ),
    0
  ) AS max_num
FROM public.business_memberships bm
WHERE bm.employee_code IS NOT NULL
GROUP BY bm.business_id
ON CONFLICT (business_id) DO UPDATE
SET last_number = GREATEST(
  public.business_employee_sequences.last_number,
  EXCLUDED.last_number
);

CREATE OR REPLACE FUNCTION public.accept_employee_invitation(
  p_token_hash TEXT,
  p_user_id UUID,
  p_phone TEXT DEFAULT NULL
)
RETURNS TABLE (
  business_id UUID,
  employee_code TEXT,
  full_name TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
#variable_conflict use_column
DECLARE
  v_token_hash TEXT;
  v_invitation_id UUID;
  v_inv RECORD;
  v_final_phone TEXT;
  v_input_phone TEXT;
  v_next_number INTEGER;
  v_employee_code TEXT;
BEGIN
  v_token_hash := NULLIF(pg_catalog.btrim(p_token_hash), '');
  IF v_token_hash IS NULL OR pg_catalog.char_length(v_token_hash) <> 64 THEN
    RAISE EXCEPTION 'A valid SHA-256 token_hash is required.' USING ERRCODE = '22023';
  END IF;

  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'user_id is required.' USING ERRCODE = '22023';
  END IF;

  -- Locate invitation via hashed token
  SELECT s.invitation_id
  INTO v_invitation_id
  FROM public.business_invitation_secrets s
  WHERE s.token_hash = v_token_hash
  LIMIT 1;

  IF v_invitation_id IS NULL THEN
    RAISE EXCEPTION 'Invalid invitation token.' USING ERRCODE = 'P0002';
  END IF;

  -- Lock the invitation row to prevent concurrent or replay acceptance
  SELECT bi.*
  INTO v_inv
  FROM public.business_invitations bi
  WHERE bi.id = v_invitation_id
  FOR UPDATE;

  IF v_inv.id IS NULL THEN
    RAISE EXCEPTION 'Invitation not found.' USING ERRCODE = 'P0002';
  END IF;

  IF pg_catalog.upper(v_inv.invited_role::TEXT) <> 'EMPLOYEE' THEN
    RAISE EXCEPTION 'Only EMPLOYEE invitations can be accepted here.' USING ERRCODE = '42501';
  END IF;

  IF pg_catalog.upper(v_inv.status::TEXT) <> 'PENDING' THEN
    RAISE EXCEPTION 'This invitation has already been used or revoked.' USING ERRCODE = '42501';
  END IF;

  IF v_inv.expires_at <= pg_catalog.now() THEN
    RAISE EXCEPTION 'This invitation has expired.' USING ERRCODE = '42501';
  END IF;

  -- Enforce phone immutability when owner supplied a phone number
  v_input_phone := NULLIF(pg_catalog.btrim(p_phone), '');
  IF NULLIF(pg_catalog.btrim(v_inv.phone), '') IS NOT NULL THEN
    IF v_input_phone IS NOT NULL AND v_input_phone <> pg_catalog.btrim(v_inv.phone) THEN
      RAISE EXCEPTION 'Owner-supplied phone number cannot be replaced.' USING ERRCODE = '42501';
    END IF;
    v_final_phone := pg_catalog.btrim(v_inv.phone);
  ELSE
    IF v_input_phone IS NULL THEN
      RAISE EXCEPTION 'Phone number is required to accept this invitation.' USING ERRCODE = '22023';
    END IF;
    v_final_phone := v_input_phone;
  END IF;

  -- Prevent duplicate active membership for the same user in this business
  IF EXISTS (
    SELECT 1
    FROM public.business_memberships bm
    WHERE bm.business_id = v_inv.business_id
      AND bm.user_id = p_user_id
  ) THEN
    RAISE EXCEPTION 'User is already a member of this business.' USING ERRCODE = '23505';
  END IF;

  -- Atomically reserve next per-business employee code (EMP-001, EMP-002, ...)
  INSERT INTO public.business_employee_sequences (business_id, last_number, updated_at)
  VALUES (v_inv.business_id, 1, pg_catalog.now())
  ON CONFLICT (business_id) DO UPDATE
  SET
    last_number = public.business_employee_sequences.last_number + 1,
    updated_at = pg_catalog.now()
  RETURNING last_number INTO v_next_number;

  v_employee_code := 'EMP-' || pg_catalog.lpad(v_next_number::TEXT, 3, '0');

  -- Create ACTIVE EMPLOYEE membership (no warehouse assignment)
  INSERT INTO public.business_memberships (
    business_id,
    user_id,
    role,
    status,
    employee_code,
    joined_at,
    created_at
  )
  VALUES (
    v_inv.business_id,
    p_user_id,
    'EMPLOYEE',
    'ACTIVE',
    v_employee_code,
    pg_catalog.now(),
    pg_catalog.now()
  );

  -- Mark invitation as ACCEPTED (single-use)
  UPDATE public.business_invitations
  SET
    status = 'ACCEPTED',
    accepted_by = p_user_id,
    accepted_at = pg_catalog.now(),
    phone = v_final_phone
  WHERE id = v_inv.id;

  -- Ensure user_profiles row exists with full_name
  INSERT INTO public.user_profiles (id, full_name)
  VALUES (p_user_id, v_inv.full_name)
  ON CONFLICT (id) DO UPDATE
  SET full_name = COALESCE(NULLIF(pg_catalog.btrim(public.user_profiles.full_name), ''), EXCLUDED.full_name);

  RETURN QUERY SELECT v_inv.business_id, v_employee_code, v_inv.full_name;
END;
$$;

REVOKE ALL ON FUNCTION public.accept_employee_invitation(TEXT, UUID, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.accept_employee_invitation(TEXT, UUID, TEXT) FROM anon;
REVOKE ALL ON FUNCTION public.accept_employee_invitation(TEXT, UUID, TEXT) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.accept_employee_invitation(TEXT, UUID, TEXT) TO service_role;

NOTIFY pgrst, 'reload schema';
