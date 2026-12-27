import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { requirePlatformAdmin } from '../../middleware/platform-admin.js';
import { supabaseAdmin } from '../../lib/supabase.js';
import { ensureScheduledReportsForBusiness } from '../../lib/stock-reports-builder.js';
import type { ReportFrequency } from '../../lib/stock-reports-schedule.js';
import { recordPlatformAudit } from '../../lib/platform-audit.js';
import { scrubPii } from '../../lib/pii-scrubber.js';

export const adminReportsMonitorRouter = Router();

adminReportsMonitorRouter.use(requirePlatformAdmin);

const rerunSchema = z.object({
  businessId: z.string().uuid('Valid businessId UUID is required.'),
  frequency: z.enum(['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY']).optional(),
});

/**
 * GET /api/admin/reports/runs
 * Lists IST cron execution logs across all businesses.
 */
adminReportsMonitorRouter.get('/runs', async (req: Request, res: Response): Promise<void> => {
  try {
    const frequency =
      typeof req.query.frequency === 'string' ? req.query.frequency.trim().toUpperCase() : '';
    const status = typeof req.query.status === 'string' ? req.query.status.trim().toUpperCase() : '';
    const businessId = typeof req.query.businessId === 'string' ? req.query.businessId.trim() : '';

    let query = supabaseAdmin
      .from('stock_report_scheduler_runs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(150);

    if (frequency && ['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'].includes(frequency)) {
      query = query.eq('frequency', frequency);
    }
    if (status && ['SUCCESS', 'FAILED', 'SKIPPED'].includes(status)) {
      query = query.eq('status', status);
    }
    if (businessId) {
      query = query.eq('business_id', businessId);
    }

    const { data: runs, error } = await query;
    if (error) {
      res.status(500).json({ success: false, error: { message: error.message, code: 'RUNS_LOAD_FAILED' } });
      return;
    }

    const bizIds = Array.from(
      new Set((runs || []).map((r) => r.business_id).filter((id): id is string => Boolean(id)))
    );
    const bizMap = new Map<string, string>();
    if (bizIds.length > 0) {
      const { data: businesses } = await supabaseAdmin
        .from('businesses')
        .select('id, name')
        .in('id', bizIds);
      for (const b of businesses || []) {
        bizMap.set(b.id, b.name);
      }
    }

    res.status(200).json({
      success: true,
      data: {
        runs: (runs || []).map((r) => ({
          ...r,
          businessName: r.business_id ? bizMap.get(r.business_id) || r.business_id : null,
        })),
      },
    });
  } catch (err) {
    console.error('[Admin Reports Monitor] Runs load failed:', err);
    res.status(500).json({
      success: false,
      error: { message: 'Failed to load scheduler runs.', code: 'SCHEDULER_RUNS_ERROR' },
    });
  }
});

/**
 * POST /api/admin/reports/rerun
 * Triggers manual catch-up report verification/generation for a specific business.
 */
adminReportsMonitorRouter.post('/rerun', async (req: Request, res: Response): Promise<void> => {
  const parsed = rerunSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      error: { message: parsed.error.issues[0]?.message || 'Invalid rerun payload.', code: 'VALIDATION_ERROR' },
    });
    return;
  }

  const { businessId, frequency } = parsed.data;
  const startedAt = Date.now();
  const resolvedFreq: ReportFrequency = frequency || 'DAILY';

  try {
    const { data: biz, error: bizErr } = await supabaseAdmin
      .from('businesses')
      .select('id, name')
      .eq('id', businessId)
      .maybeSingle();

    if (bizErr || !biz) {
      res.status(404).json({ success: false, error: { message: 'Business not found.', code: 'NOT_FOUND' } });
      return;
    }

    const generated = await ensureScheduledReportsForBusiness(businessId, {
      reportType: frequency,
      triggerSource: 'MANUAL',
    });

    const durationMs = Date.now() - startedAt;

    await supabaseAdmin.from('stock_report_scheduler_runs').insert({
      frequency: resolvedFreq,
      trigger_type: 'MANUAL_ADMIN_RERUN',
      business_id: businessId,
      status: 'SUCCESS',
      duration_ms: durationMs,
      triggered_by: req.platformAdmin?.userId ?? null,
    });

    await recordPlatformAudit(req, {
      action: 'STOCK_REPORT_MANUAL_RERUN',
      targetType: 'BUSINESS',
      targetId: businessId,
      targetBusinessId: businessId,
      diffJson: { frequency: frequency || 'ALL', generatedCount: generated.length, durationMs },
    });

    res.status(200).json({
      success: true,
      data: {
        businessId,
        businessName: biz.name,
        verifiedReportCount: generated.length,
        durationMs,
      },
    });
  } catch (err) {
    const durationMs = Date.now() - startedAt;
    const errorMsg = scrubPii(err instanceof Error ? err.message : String(err), 800);

    await supabaseAdmin.from('stock_report_scheduler_runs').insert({
      frequency: resolvedFreq,
      trigger_type: 'MANUAL_ADMIN_RERUN',
      business_id: businessId,
      status: 'FAILED',
      error_summary: errorMsg,
      duration_ms: durationMs,
      triggered_by: req.platformAdmin?.userId ?? null,
    });

    res.status(500).json({
      success: false,
      error: { message: errorMsg || 'Manual report rerun failed.', code: 'REPORT_RERUN_FAILED' },
    });
  }
});
