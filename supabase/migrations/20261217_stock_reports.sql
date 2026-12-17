-- ============================================================================
-- DhaanyaOS Stock Reports — Scheduled Business Stock Exchange & Stock Reports
-- ============================================================================
-- Stores scheduled (and on-demand) Daily, Weekly, Monthly, and Yearly stock
-- reports generated in IST (Asia/Kolkata) per business:
--   * DAILY   : Midnight 12:00 AM IST
--   * WEEKLY  : Sunday 12:30 AM IST
--   * MONTHLY : 1st of month 1:00 AM IST
--   * YEARLY  : 1st January 2:00 AM IST
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.stock_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  report_type TEXT NOT NULL CHECK (report_type IN ('DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY')),
  period_key TEXT NOT NULL,
  period_label TEXT NOT NULL,
  period_start_date DATE NOT NULL,
  period_end_date DATE NOT NULL,
  period_start_utc TIMESTAMPTZ NOT NULL,
  period_end_utc TIMESTAMPTZ NOT NULL,
  scheduled_for_ist TIMESTAMPTZ NOT NULL,
  generated_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now(),
  trigger_source TEXT NOT NULL DEFAULT 'SCHEDULED' CHECK (
    trigger_source IN ('SCHEDULED', 'CATCHUP', 'MANUAL')
  ),
  summary_json JSONB NOT NULL,
  payload_json JSONB NOT NULL,

  CONSTRAINT uq_stock_reports_biz_type_period UNIQUE (business_id, report_type, period_key),
  CONSTRAINT chk_stock_reports_dates CHECK (period_end_date >= period_start_date)
);

CREATE INDEX IF NOT EXISTS idx_stock_reports_biz_type_end
  ON public.stock_reports (business_id, report_type, period_end_date DESC, generated_at DESC);

ALTER TABLE public.stock_reports ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS stock_reports_owner_select ON public.stock_reports;
CREATE POLICY stock_reports_owner_select
  ON public.stock_reports
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.business_memberships bm
      WHERE bm.business_id = stock_reports.business_id
        AND bm.user_id = auth.uid()
        AND bm.status = 'ACTIVE'
        AND UPPER(bm.role) IN ('OWNER', 'ADMIN')
    )
  );

-- Grants for Stock Reports table and read-only service_role access for background IST cron job
GRANT SELECT ON TABLE public.stock_reports TO authenticated;
GRANT ALL ON TABLE public.stock_reports TO service_role;

GRANT SELECT ON TABLE
  public.stock_transactions,
  public.stock_ledger_entries,
  public.warehouse_commodity_balances,
  public.stock_transaction_submissions
TO service_role;
