-- ============================================================================
-- DhaanyaOS Consented Support View — Read-Only SELECT Grants for service_role
-- ============================================================================
-- 20261210_stock_ledger_schema.sql revoked all table privileges from service_role
-- on stock tables; 20261217_stock_reports.sql restored SELECT on four of them.
-- This restores read-only SELECT for service_role on the remaining three stock
-- tables so Consented Read-Only Support View (Stock History, Stock Approvals,
-- Submission Reviews, and Opening Balances) can query them without write access.
-- ============================================================================

GRANT SELECT ON TABLE
  public.stock_transaction_submission_items,
  public.stock_transaction_reviews,
  public.warehouse_opening_stocks
TO service_role;
