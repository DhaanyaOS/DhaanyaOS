import { Router, Request, Response } from 'express';
import { requirePlatformAdmin } from '../../middleware/platform-admin.js';
import { supabaseAdmin } from '../../lib/supabase.js';

export const adminDashboardRouter = Router();

adminDashboardRouter.use(requirePlatformAdmin);

/**
 * GET /api/admin/overview
 * Platform adoption snapshot, system memory/uptime health, and latest scheduler outcomes.
 */
adminDashboardRouter.get('/', async (_req: Request, res: Response): Promise<void> => {
  try {
    const yesterdayIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

    const [
      businessesRes,
      membershipsRes,
      warehousesRes,
      commoditiesRes,
      submissions24hRes,
      openFeedbackRes,
      recentRunsRes,
      recentErrorsRes,
      activeIncidentsRes,
    ] = await Promise.all([
      supabaseAdmin.from('businesses').select('id, account_status, is_sandbox', { count: 'exact' }),
      supabaseAdmin
        .from('business_memberships')
        .select('id, role, status', { count: 'exact' })
        .eq('status', 'ACTIVE'),
      supabaseAdmin.from('warehouses').select('id', { count: 'exact', head: true }),
      supabaseAdmin.from('business_commodities').select('id', { count: 'exact', head: true }),
      supabaseAdmin
        .from('stock_transaction_submissions')
        .select('id', { count: 'exact', head: true })
        .gte('submitted_at', yesterdayIso),
      supabaseAdmin
        .from('client_feedback_reports')
        .select('id', { count: 'exact', head: true })
        .in('status', ['OPEN', 'IN_PROGRESS']),
      supabaseAdmin
        .from('stock_report_scheduler_runs')
        .select('id, frequency, trigger_type, status, duration_ms, created_at, business_id, error_summary')
        .order('created_at', { ascending: false })
        .limit(12),
      supabaseAdmin
        .from('platform_error_logs')
        .select('id', { count: 'exact', head: true })
        .gte('created_at', yesterdayIso),
      supabaseAdmin
        .from('security_incidents')
        .select('id, severity, title, status, dpb_notification_due_at, reported_at')
        .in('status', ['INVESTIGATING', 'NOTIFIED']),
    ]);

    const businesses = (businessesRes.data || []) as Array<{
      id: string;
      account_status: string;
      is_sandbox: boolean;
    }>;

    const statusCounts = {
      ACTIVE: 0,
      TRIAL: 0,
      PENDING: 0,
      SUSPENDED: 0,
      SANDBOX: 0,
    };

    for (const biz of businesses) {
      const st = (biz.account_status || 'ACTIVE').toUpperCase();
      if (st === 'ACTIVE' || st === 'TRIAL' || st === 'PENDING' || st === 'SUSPENDED') {
        statusCounts[st] += 1;
      }
      if (biz.is_sandbox) {
        statusCounts.SANDBOX += 1;
      }
    }

    const memberships = (membershipsRes.data || []) as Array<{ role: string }>;
    let ownerCount = 0;
    let employeeCount = 0;
    for (const m of memberships) {
      const r = (m.role || '').toUpperCase();
      if (r === 'OWNER' || r === 'ADMIN') ownerCount += 1;
      else if (r === 'EMPLOYEE') employeeCount += 1;
    }

    const mem = process.memoryUsage();
    const recentRuns = recentRunsRes.data || [];
    const failedRunsRecent = recentRuns.filter((r) => r.status === 'FAILED').length;

    res.status(200).json({
      success: true,
      data: {
        metrics: {
          totalBusinesses: businesses.length,
          statusCounts,
          activeOwners: ownerCount,
          activeEmployees: employeeCount,
          totalWarehouses: warehousesRes.count ?? 0,
          totalCommodities: commoditiesRes.count ?? 0,
          submissionsLast24h: submissions24hRes.count ?? 0,
          openFeedbackCount: openFeedbackRes.count ?? 0,
          errorsLast24h: recentErrorsRes.count ?? 0,
          failedRunsRecent,
        },
        system: {
          nodeVersion: process.version,
          uptimeSeconds: Math.round(process.uptime()),
          rssMb: Math.round((mem.rss / (1024 * 1024)) * 10) / 10,
          heapUsedMb: Math.round((mem.heapUsed / (1024 * 1024)) * 10) / 10,
          dbHealthy: !businessesRes.error,
          timestamp: new Date().toISOString(),
        },
        recentSchedulerRuns: recentRuns,
        activeIncidents: activeIncidentsRes.data || [],
      },
    });
  } catch (err) {
    console.error('[Admin Dashboard] Failed to load overview:', err);
    res.status(500).json({
      success: false,
      error: { message: 'Failed to load platform overview.', code: 'ADMIN_OVERVIEW_FAILED' },
    });
  }
});
