import { Router, Request, Response } from 'express';
import { supabase, supabaseAdmin } from '../lib/supabase.js';

export const healthRouter = Router();

/**
 * Shared status response handler for root and health endpoints.
 */
function sendApiStatus(_req: Request, res: Response): void {
  res.status(200).json({
    success: true,
    message: 'DhaanyaOS API is running',
    healthEndpoint: '/api/health',
    timestamp: new Date().toISOString(),
  });
}

healthRouter.get('/', sendApiStatus);
healthRouter.get('/health', sendApiStatus);

/**
 * GET /api/platform-notice
 * Public non-sensitive platform banner, maintenance state, onboarding gate state,
 * Grievance Officer details (SPDI Rule 5(9) / DPDP Sec 13), and optional owner breach advisories.
 */
healthRouter.get('/platform-notice', async (req: Request, res: Response): Promise<void> => {
  try {
    const nowIso = new Date().toISOString();
    let callerBusinessId: string | null = null;
    let callerRole: string | null = null;

    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.substring(7).trim();
      if (token) {
        const { data: userData } = await supabase.auth.getUser(token);
        if (userData?.user?.id) {
          const { data: membership } = await supabaseAdmin
            .from('business_memberships')
            .select('business_id, role')
            .eq('user_id', userData.user.id)
            .eq('status', 'ACTIVE')
            .maybeSingle();
          callerBusinessId = membership?.business_id ?? null;
          callerRole = membership?.role ? String(membership.role).toUpperCase() : null;
        }
      }
    }

    const [settingsRes, announcementsRes, incidentsRes] = await Promise.all([
      supabaseAdmin
        .from('platform_settings')
        .select('key, value_json')
        .in('key', ['onboarding_gate', 'maintenance_mode', 'grievance_officer', 'global_feature_flags']),
      supabaseAdmin
        .from('platform_announcements')
        .select('id, title_i18n, body_i18n, tone, target_roles, ends_at, created_at')
        .eq('is_active', true)
        .order('created_at', { ascending: false })
        .limit(5),
      callerBusinessId && (callerRole === 'OWNER' || callerRole === 'ADMIN')
        ? supabaseAdmin
            .from('security_incidents')
            .select('id, severity, title, summary, affected_scope, affected_business_ids, notified_at')
            .eq('notify_owners', true)
            .in('status', ['NOTIFIED', 'INVESTIGATING'])
            .order('reported_at', { ascending: false })
            .limit(5)
        : Promise.resolve({ data: [] }),
    ]);

    const settings: Record<string, unknown> = {};
    for (const row of settingsRes.data || []) {
      settings[row.key] = row.value_json;
    }

    const activeAnnouncements = (announcementsRes.data || []).filter((a) => {
      if (a.ends_at && a.ends_at <= nowIso) return false;
      if (callerRole && Array.isArray(a.target_roles) && !a.target_roles.includes(callerRole)) {
        return false;
      }
      return true;
    });

    const ownerSecurityNotices = (incidentsRes.data || []).filter((inc) => {
      if (inc.affected_scope === 'ALL_BUSINESSES') return true;
      return (
        Boolean(callerBusinessId) &&
        Array.isArray(inc.affected_business_ids) &&
        inc.affected_business_ids.includes(callerBusinessId)
      );
    });

    res.status(200).json({
      success: true,
      data: {
        onboardingGate: settings.onboarding_gate ?? {
          requireCode: false,
          publicRegistrationEnabled: true,
        },
        maintenanceMode: settings.maintenance_mode ?? {
          enabled: false,
          message: '',
          minAppVersion: '1.1.0',
        },
        grievanceOfficer: settings.grievance_officer ?? null,
        globalFlags: settings.global_feature_flags ?? {
          clientFeedback: true,
          supportConsentToggle: true,
        },
        announcements: activeAnnouncements,
        securityNotices: ownerSecurityNotices.map((n) => ({
          id: n.id,
          severity: n.severity,
          title: n.title,
          summary: n.summary,
          notifiedAt: n.notified_at,
        })),
      },
    });
  } catch (err) {
    console.warn('[Platform Notice] Fallback response:', err);
    res.status(200).json({
      success: true,
      data: {
        onboardingGate: { requireCode: false, publicRegistrationEnabled: true },
        maintenanceMode: { enabled: false, message: '', minAppVersion: '1.1.0' },
        grievanceOfficer: null,
        globalFlags: { clientFeedback: true, supportConsentToggle: true },
        announcements: [],
        securityNotices: [],
      },
    });
  }
});

