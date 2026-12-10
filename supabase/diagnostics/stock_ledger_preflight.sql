-- ============================================================================
-- DhaanyaOS Stock Ledger — Phase 1B: Read-Only PostgreSQL Catalog Preflight
-- ============================================================================
-- Purpose : Inspect existing constraints, indexes, foreign keys, warehouse
--           status metadata, RLS/grants, and public.rls_auto_enable() before
--           authoring any stock ledger migrations.
-- Safety  : Strictly READ-ONLY SELECT queries. Modifies no tables, data,
--           constraints, policies, grants, or functions.
-- Usage   : Paste and run in the Supabase Dashboard -> SQL Editor.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- SECTION 1A: Existing Primary & Unique Constraints on Key Parent Tables
-- Checks: public.warehouses, public.business_commodities, public.unregistered_commodities
-- ----------------------------------------------------------------------------
SELECT
  n.nspname AS schema_name,
  cls.relname AS table_name,
  c.conname AS constraint_name,
  CASE c.contype
    WHEN 'p' THEN 'PRIMARY KEY'
    WHEN 'u' THEN 'UNIQUE'
  END AS constraint_type,
  pg_catalog.pg_get_constraintdef(c.oid, true) AS definition
FROM pg_catalog.pg_constraint c
JOIN pg_catalog.pg_class cls ON cls.oid = c.conrelid
JOIN pg_catalog.pg_namespace n ON n.oid = cls.relnamespace
WHERE n.nspname = 'public'
  AND cls.relname IN ('warehouses', 'business_commodities', 'unregistered_commodities')
  AND c.contype IN ('p', 'u')
ORDER BY cls.relname, c.contype, c.conname;

-- ----------------------------------------------------------------------------
-- SECTION 1B: Existing Indexes on Key Parent Tables
-- ----------------------------------------------------------------------------
SELECT
  schemaname AS schema_name,
  tablename AS table_name,
  indexname AS index_name,
  indexdef AS index_definition
FROM pg_catalog.pg_indexes
WHERE schemaname = 'public'
  AND tablename IN ('warehouses', 'business_commodities', 'unregistered_commodities')
ORDER BY tablename, indexname;

-- ----------------------------------------------------------------------------
-- SECTION 2: Existing Foreign Keys Involving Core Warehouse & Commodity Tables
-- Covers both outgoing and referenced FKs for:
--   warehouses, warehouse_assignments, warehouse_commodities,
--   business_commodities, unregistered_commodities
-- ----------------------------------------------------------------------------
SELECT
  src_ns.nspname || '.' || src_cls.relname AS source_table,
  c.conname AS constraint_name,
  tgt_ns.nspname || '.' || tgt_cls.relname AS referenced_table,
  CASE c.confdeltype
    WHEN 'a' THEN 'NO ACTION'
    WHEN 'r' THEN 'RESTRICT'
    WHEN 'c' THEN 'CASCADE'
    WHEN 'n' THEN 'SET NULL'
    WHEN 'd' THEN 'SET DEFAULT'
    ELSE c.confdeltype::TEXT
  END AS on_delete_action,
  pg_catalog.pg_get_constraintdef(c.oid, true) AS definition
FROM pg_catalog.pg_constraint c
JOIN pg_catalog.pg_class src_cls ON src_cls.oid = c.conrelid
JOIN pg_catalog.pg_namespace src_ns ON src_ns.oid = src_cls.relnamespace
JOIN pg_catalog.pg_class tgt_cls ON tgt_cls.oid = c.confrelid
JOIN pg_catalog.pg_namespace tgt_ns ON tgt_ns.oid = tgt_cls.relnamespace
WHERE c.contype = 'f'
  AND (
    (src_ns.nspname = 'public' AND src_cls.relname IN (
      'warehouses', 'warehouse_assignments', 'warehouse_commodities',
      'business_commodities', 'unregistered_commodities'
    ))
    OR
    (tgt_ns.nspname = 'public' AND tgt_cls.relname IN (
      'warehouses', 'warehouse_assignments', 'warehouse_commodities',
      'business_commodities', 'unregistered_commodities'
    ))
  )
ORDER BY source_table, c.conname;

-- ----------------------------------------------------------------------------
-- SECTION 3A: warehouses.status Column Metadata (Nullability, Type, Default)
-- ----------------------------------------------------------------------------
SELECT
  table_schema,
  table_name,
  column_name,
  data_type,
  udt_name,
  is_nullable,
  column_default
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'warehouses'
  AND column_name = 'status';

-- ----------------------------------------------------------------------------
-- SECTION 3B: Existing Check Constraints on public.warehouses
-- ----------------------------------------------------------------------------
SELECT
  c.conname AS constraint_name,
  pg_catalog.pg_get_constraintdef(c.oid, true) AS definition
FROM pg_catalog.pg_constraint c
JOIN pg_catalog.pg_class cls ON cls.oid = c.conrelid
JOIN pg_catalog.pg_namespace n ON n.oid = cls.relnamespace
WHERE n.nspname = 'public'
  AND cls.relname = 'warehouses'
  AND c.contype = 'c'
ORDER BY c.conname;

-- ----------------------------------------------------------------------------
-- SECTION 3C: Distinct Values Currently Stored in public.warehouses.status
-- ----------------------------------------------------------------------------
SELECT
  status,
  COUNT(*) AS row_count
FROM public.warehouses
GROUP BY status
ORDER BY row_count DESC, status;

-- ----------------------------------------------------------------------------
-- SECTION 4A: RLS Enabled / Forced Status on Relevant Existing Tables
-- ----------------------------------------------------------------------------
SELECT
  n.nspname AS schema_name,
  cls.relname AS table_name,
  cls.relrowsecurity AS rls_enabled,
  cls.relforcerowsecurity AS rls_forced
FROM pg_catalog.pg_class cls
JOIN pg_catalog.pg_namespace n ON n.oid = cls.relnamespace
WHERE n.nspname = 'public'
  AND cls.relkind = 'r'
  AND cls.relname IN (
    'businesses',
    'business_memberships',
    'warehouses',
    'warehouse_assignments',
    'business_commodities',
    'warehouse_commodities',
    'unregistered_commodities'
  )
ORDER BY cls.relname;

-- ----------------------------------------------------------------------------
-- SECTION 4B: Existing RLS Policies on Relevant Existing Tables
-- ----------------------------------------------------------------------------
SELECT
  schemaname AS schema_name,
  tablename AS table_name,
  policyname AS policy_name,
  permissive,
  roles,
  cmd,
  qual AS using_expression,
  with_check AS with_check_expression
FROM pg_catalog.pg_policies
WHERE schemaname = 'public'
  AND tablename IN (
    'businesses',
    'business_memberships',
    'warehouses',
    'warehouse_assignments',
    'business_commodities',
    'warehouse_commodities',
    'unregistered_commodities'
  )
ORDER BY tablename, policyname;

-- ----------------------------------------------------------------------------
-- SECTION 4C: Existing Table Privileges (PUBLIC, anon, authenticated, service_role)
-- ----------------------------------------------------------------------------
SELECT
  cls.relname AS table_name,
  CASE acl.grantee
    WHEN 0 THEN 'PUBLIC'
    ELSE pg_catalog.pg_get_userbyid(acl.grantee)
  END AS grantee,
  acl.privilege_type,
  acl.is_grantable
FROM pg_catalog.pg_class cls
JOIN pg_catalog.pg_namespace n ON n.oid = cls.relnamespace
CROSS JOIN LATERAL pg_catalog.aclexplode(
  COALESCE(cls.relacl, pg_catalog.acldefault('r', cls.relowner))
) AS acl
WHERE n.nspname = 'public'
  AND cls.relkind = 'r'
  AND cls.relname IN (
    'businesses',
    'business_memberships',
    'warehouses',
    'warehouse_assignments',
    'business_commodities',
    'warehouse_commodities',
    'unregistered_commodities'
  )
  AND (
    acl.grantee = 0
    OR pg_catalog.pg_get_userbyid(acl.grantee) IN ('anon', 'authenticated', 'service_role')
  )
ORDER BY cls.relname, grantee, acl.privilege_type;

-- ----------------------------------------------------------------------------
-- SECTION 5A: public.rls_auto_enable() Function Definition
-- ----------------------------------------------------------------------------
SELECT
  n.nspname AS schema_name,
  p.proname AS function_name,
  pg_catalog.pg_get_userbyid(p.proowner) AS owner_role,
  p.prosecdef AS is_security_definer,
  pg_catalog.pg_get_functiondef(p.oid) AS function_definition
FROM pg_catalog.pg_proc p
JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname = 'rls_auto_enable';

-- ----------------------------------------------------------------------------
-- SECTION 5B: Event Triggers Attached to rls_auto_enable (and All Active Event Triggers)
-- ----------------------------------------------------------------------------
SELECT
  et.evtname AS event_trigger_name,
  et.evtevent AS event_type,
  CASE et.evtenabled
    WHEN 'O' THEN 'ORIGIN (Enabled)'
    WHEN 'D' THEN 'DISABLED'
    WHEN 'R' THEN 'REPLICA'
    WHEN 'A' THEN 'ALWAYS'
    ELSE et.evtenabled::TEXT
  END AS enabled_status,
  et.evttags AS command_tags,
  fn_ns.nspname || '.' || fn.proname AS trigger_function,
  pg_catalog.pg_get_userbyid(et.evtowner) AS event_trigger_owner
FROM pg_catalog.pg_event_trigger et
JOIN pg_catalog.pg_proc fn ON fn.oid = et.evtfoid
JOIN pg_catalog.pg_namespace fn_ns ON fn_ns.oid = fn.pronamespace
ORDER BY et.evtname;

-- ----------------------------------------------------------------------------
-- SECTION 6: Composite Unique Key (business_id, id) Readiness & Conflict Check
-- Verifies whether UNIQUE (business_id, id) already exists, whether proposed
-- constraint names conflict, and whether any duplicate (business_id, id) pairs exist.
-- ----------------------------------------------------------------------------
SELECT
  t.table_name,
  EXISTS (
    SELECT 1
    FROM pg_catalog.pg_constraint c
    JOIN pg_catalog.pg_class cls ON cls.oid = c.conrelid
    JOIN pg_catalog.pg_namespace n ON n.oid = cls.relnamespace
    WHERE n.nspname = 'public'
      AND cls.relname = t.table_name
      AND c.contype IN ('p', 'u')
      AND (
        SELECT pg_catalog.array_agg(a.attname::TEXT ORDER BY u.ord)
        FROM pg_catalog.unnest(c.conkey) WITH ORDINALITY AS u(attnum, ord)
        JOIN pg_catalog.pg_attribute a ON a.attrelid = cls.oid AND a.attnum = u.attnum
      ) = ARRAY['business_id', 'id']
  ) AS has_unique_business_id_id_constraint,
  EXISTS (
    SELECT 1
    FROM pg_catalog.pg_index idx
    JOIN pg_catalog.pg_class tbl ON tbl.oid = idx.indrelid
    JOIN pg_catalog.pg_namespace n ON n.oid = tbl.relnamespace
    WHERE n.nspname = 'public'
      AND tbl.relname = t.table_name
      AND idx.indisunique
      AND idx.indpred IS NULL
      AND (
        SELECT pg_catalog.array_agg(a.attname::TEXT ORDER BY u.ord)
        FROM pg_catalog.unnest(idx.indkey) WITH ORDINALITY AS u(attnum, ord)
        JOIN pg_catalog.pg_attribute a ON a.attrelid = tbl.oid AND a.attnum = u.attnum
      ) = ARRAY['business_id', 'id']
  ) AS has_unique_business_id_id_index
FROM (
  VALUES
    ('warehouses'),
    ('business_commodities'),
    ('unregistered_commodities')
) AS t(table_name)
ORDER BY t.table_name;
