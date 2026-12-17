import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { createUserSupabaseClient } from '../lib/supabase.js';
import { isOwnerOrAdminRole, resolveCallerActiveMembership } from '../lib/membership.js';
import {
  getScheduleInfo,
  REPORT_FREQUENCIES,
  ReportFrequency,
} from '../lib/stock-reports-schedule.js';
import {
  ensureScheduledReportsForBusiness,
  generateLiveReportForBusiness,
  resolveSingleStockReport,
} from '../lib/stock-reports-builder.js';
import {
  streamStockReportExcel,
  streamStockReportPdf,
} from '../lib/stock-reports-export.js';

export const stockReportsRouter = Router();

const reportTypeSchema = z.enum(['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY']);
const exportFormatSchema = z.enum(['xlsx', 'pdf']);
const listQuerySchema = z.object({
  type: reportTypeSchema.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).max(10_000).default(0),
});
const generateBodySchema = z.object({
  type: reportTypeSchema.default('DAILY'),
  mode: z.enum(['CURRENT', 'CATCHUP']).default('CURRENT'),
});

function sendRouteError(res: Response, status: number, message: string, code: string): void {
  res.status(status).json({ success: false, error: { message, code } });
}

function extractCallerIdentity(req: Request): { userId: string; fullName?: string } | undefined {
  const userId = req.user?.id;
  if (!userId) return undefined;
  const fullName =
    (typeof req.user?.rawUser?.user_metadata?.full_name === 'string' &&
      req.user.rawUser.user_metadata.full_name.trim()) ||
    (typeof req.user?.rawUser?.user_metadata?.name === 'string' &&
      req.user.rawUser.user_metadata.name.trim()) ||
    req.user?.email ||
    undefined;
  return { userId, fullName };
}

stockReportsRouter.get(
  '/reports',
  requireAuth,
  async (req: Request, res: Response): Promise<void> => {
    const token = req.token;
    const userId = req.user?.id;
    if (!token || !userId) {
      sendRouteError(res, 401, 'Authentication token missing.', 'UNAUTHORIZED');
      return;
    }

    const membership = await resolveCallerActiveMembership(token, userId, res);
    if (!membership) return;
    if (!isOwnerOrAdminRole(membership.role)) {
      sendRouteError(res, 403, 'Only OWNER and ADMIN members can access stock reports.', 'FORBIDDEN');
      return;
    }

    const parsed = listQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      sendRouteError(
        res,
        400,
        parsed.error.issues[0]?.message || 'Invalid stock report query parameters.',
        'VALIDATION_ERROR'
      );
      return;
    }

    const { type, limit, offset } = parsed.data;
    const now = new Date();
    const userClient = createUserSupabaseClient(token);
    const callerIdentity = extractCallerIdentity(req);

    try {
      const allReports = await ensureScheduledReportsForBusiness(membership.businessId, {
        reportType: type,
        triggerSource: 'CATCHUP',
        now,
        dbClient: userClient,
        callerIdentity,
      });

      const pageItems = allReports.slice(offset, offset + limit).map(
        ({
          movements: _movements,
          warehouseBalances: _balances,
          actorSummaries: _actorSummaries,
          ...summaryItem
        }) => summaryItem
      );

      const schedules = Object.fromEntries(
        REPORT_FREQUENCIES.map((freq) => [freq, getScheduleInfo(freq, now)])
      ) as Record<ReportFrequency, ReturnType<typeof getScheduleInfo>>;

      res.status(200).json({
        success: true,
        data: {
          reports: pageItems,
          schedules,
          pagination: {
            limit,
            offset,
            total: allReports.length,
          },
        },
      });
    } catch (error) {
      console.error('[Stock Reports Route] Failed to list stock reports:', error);
      sendRouteError(
        res,
        500,
        error instanceof Error ? error.message : 'Failed to load stock reports.',
        'STOCK_REPORTS_LOAD_FAILED'
      );
    }
  }
);

stockReportsRouter.post(
  '/reports/generate',
  requireAuth,
  async (req: Request, res: Response): Promise<void> => {
    const token = req.token;
    const userId = req.user?.id;
    if (!token || !userId) {
      sendRouteError(res, 401, 'Authentication token missing.', 'UNAUTHORIZED');
      return;
    }

    const membership = await resolveCallerActiveMembership(token, userId, res);
    if (!membership) return;
    if (!isOwnerOrAdminRole(membership.role)) {
      sendRouteError(res, 403, 'Only OWNER and ADMIN members can generate stock reports.', 'FORBIDDEN');
      return;
    }

    const parsed = generateBodySchema.safeParse(req.body || {});
    if (!parsed.success) {
      sendRouteError(
        res,
        400,
        parsed.error.issues[0]?.message || 'Invalid generate request.',
        'VALIDATION_ERROR'
      );
      return;
    }

    const { type, mode } = parsed.data;
    const now = new Date();
    const userClient = createUserSupabaseClient(token);
    const callerIdentity = extractCallerIdentity(req);

    try {
      if (mode === 'CATCHUP') {
        const list = await ensureScheduledReportsForBusiness(membership.businessId, {
          reportType: type,
          triggerSource: 'CATCHUP',
          now,
          dbClient: userClient,
          callerIdentity,
        });
        res.status(200).json({
          success: true,
          data: {
            report: list[0] || null,
            generatedCount: list.length,
          },
        });
        return;
      }

      const liveReport = await generateLiveReportForBusiness(
        membership.businessId,
        type,
        now,
        userClient,
        callerIdentity
      );
      res.status(200).json({
        success: true,
        data: {
          report: liveReport,
        },
      });
    } catch (error) {
      console.error('[Stock Reports Route] Failed to generate stock report:', error);
      sendRouteError(
        res,
        500,
        error instanceof Error ? error.message : 'Failed to generate stock report.',
        'STOCK_REPORT_GENERATE_FAILED'
      );
    }
  }
);

stockReportsRouter.get(
  '/reports/:reportId',
  requireAuth,
  async (req: Request, res: Response): Promise<void> => {
    const token = req.token;
    const userId = req.user?.id;
    if (!token || !userId) {
      sendRouteError(res, 401, 'Authentication token missing.', 'UNAUTHORIZED');
      return;
    }

    const membership = await resolveCallerActiveMembership(token, userId, res);
    if (!membership) return;
    if (!isOwnerOrAdminRole(membership.role)) {
      sendRouteError(res, 403, 'Only OWNER and ADMIN members can view stock reports.', 'FORBIDDEN');
      return;
    }

    const reportId = req.params.reportId;
    if (!reportId || typeof reportId !== 'string') {
      sendRouteError(res, 400, 'Invalid report ID.', 'VALIDATION_ERROR');
      return;
    }

    try {
      const userClient = createUserSupabaseClient(token);
      const report = await resolveSingleStockReport(
        membership.businessId,
        reportId,
        userClient,
        extractCallerIdentity(req)
      );
      if (!report) {
        sendRouteError(res, 404, 'Stock report not found.', 'NOT_FOUND');
        return;
      }
      res.status(200).json({ success: true, data: { report } });
    } catch (error) {
      console.error('[Stock Reports Route] Failed to read stock report:', error);
      sendRouteError(
        res,
        500,
        error instanceof Error ? error.message : 'Failed to load stock report.',
        'STOCK_REPORT_READ_FAILED'
      );
    }
  }
);

stockReportsRouter.get(
  '/reports/:reportId/export',
  requireAuth,
  async (req: Request, res: Response): Promise<void> => {
    const token = req.token;
    const userId = req.user?.id;
    if (!token || !userId) {
      sendRouteError(res, 401, 'Authentication token missing.', 'UNAUTHORIZED');
      return;
    }

    const membership = await resolveCallerActiveMembership(token, userId, res);
    if (!membership) return;
    if (!isOwnerOrAdminRole(membership.role)) {
      sendRouteError(res, 403, 'Only OWNER and ADMIN members can export stock reports.', 'FORBIDDEN');
      return;
    }

    const reportId = req.params.reportId;
    const formatResult = exportFormatSchema.safeParse(req.query.format);
    if (!reportId || typeof reportId !== 'string' || !formatResult.success) {
      sendRouteError(res, 400, 'Invalid export format. Use xlsx or pdf.', 'VALIDATION_ERROR');
      return;
    }

    try {
      const userClient = createUserSupabaseClient(token);
      const report = await resolveSingleStockReport(
        membership.businessId,
        reportId,
        userClient,
        extractCallerIdentity(req)
      );
      if (!report) {
        sendRouteError(res, 404, 'Stock report not found.', 'NOT_FOUND');
        return;
      }

      if (formatResult.data === 'xlsx') {
        await streamStockReportExcel(res, report);
      } else {
        streamStockReportPdf(res, report);
      }
    } catch (error) {
      console.error('[Stock Reports Route] Failed to export stock report:', error);
      if (res.headersSent) {
        res.destroy(error instanceof Error ? error : undefined);
        return;
      }
      sendRouteError(
        res,
        500,
        error instanceof Error ? error.message : 'Failed to export stock report.',
        'STOCK_REPORT_EXPORT_FAILED'
      );
    }
  }
);
