import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { requirePlatformAdmin, requireSuperAdmin } from '../../middleware/platform-admin.js';
import { supabaseAdmin } from '../../lib/supabase.js';
import { extractClientIp, recordPlatformAudit } from '../../lib/platform-audit.js';
import { formatIstTimestamp, isSupportConsentFlagEnabled } from '../../lib/support-context.js';

export const adminConfigRouter = Router();

adminConfigRouter.use(requirePlatformAdmin);

const ALLOWED_SETTING_KEYS = [
  'onboarding_gate',
  'maintenance_mode',
  'grievance_officer',
  'global_feature_flags',
] as const;

const settingSchemas: Record<(typeof ALLOWED_SETTING_KEYS)[number], z.ZodTypeAny> = {
  onboarding_gate: z.object({
    requireCode: z.boolean(),
    publicRegistrationEnabled: z.boolean(),
  }),
  maintenance_mode: z.object({
    enabled: z.boolean(),
    message: z.string().trim().max(500),
    minAppVersion: z.string().trim().max(32),
  }),
  grievance_officer: z.object({
    name: z.string().trim().min(2).max(120),
    email: z.string().trim().email(),
    designation: z.string().trim().min(2).max(120),
  }),
  global_feature_flags: z.object({
    clientFeedback: z.boolean(),
    supportConsentToggle: z.boolean(),
  }),
};

const businessFlagsSchema = z.object({
  flags: z.array(
    z.object({
      flagKey: z.string().trim().min(2).max(64),
      enabled: z.boolean(),
    })
  ),
});

const businessQuotasSchema = z.object({
  maxWarehouses: z.number().int().min(1).max(1000).nullable(),
  maxEmployees: z.number().int().min(1).max(5000).nullable(),
  maxDailySubmissions: z.number().int().min(1).max(10000).nullable(),
});

/**
 * GET /api/admin/config
 * Returns global settings + subscription plans.
 */
adminConfigRouter.get('/', async (_req: Request, res: Response): Promise<void> => {
  try {
    const [settingsRes, plansRes] = await Promise.all([
      supabaseAdmin.from('platform_settings').select('key, value_json, updated_at'),
      supabaseAdmin.from('subscription_plans').select('*').order('price_inr_monthly', { ascending: true }),
    ]);

    if (settingsRes.error) {
      res.status(500).json({
        success: false,
        error: { message: settingsRes.error.message, code: 'CONFIG_LOAD_FAILED' },
      });
      return;
    }

    const settingsMap: Record<string, unknown> = {};
    for (const row of settingsRes.data || []) {
      settingsMap[row.key] = row.value_json;
    }

    res.status(200).json({
      success: true,
      data: {
        settings: settingsMap,
        plans: plansRes.data || [],
      },
    });
  } catch (err) {
    console.error('[Admin Config] Load failed:', err);
    res.status(500).json({ success: false, error: { message: 'Failed to load config.', code: 'CONFIG_ERROR' } });
  }
});

/**
 * PUT /api/admin/config/:key
 * SUPER_ADMIN only: updates a validated global platform_settings key.
 */
adminConfigRouter.put('/:key', requireSuperAdmin, async (req: Request, res: Response): Promise<void> => {
  const key = typeof req.params.key === 'string' ? req.params.key : '';
  if (!(ALLOWED_SETTING_KEYS as readonly string[]).includes(key)) {
    res.status(400).json({ success: false, error: { message: 'Unsupported setting key.', code: 'INVALID_SETTING_KEY' } });
    return;
  }

  const typedKey = key as (typeof ALLOWED_SETTING_KEYS)[number];
  const parsed = settingSchemas[typedKey].safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      error: { message: parsed.error.issues[0]?.message || 'Invalid setting payload.', code: 'VALIDATION_ERROR' },
    });
    return;
  }

  try {
    const { data: prev } = await supabaseAdmin
      .from('platform_settings')
      .select('value_json')
      .eq('key', typedKey)
      .maybeSingle();

    const { data: updated, error } = await supabaseAdmin
      .from('platform_settings')
      .upsert(
        {
          key: typedKey,
          value_json: parsed.data,
          updated_by: req.platformAdmin!.userId,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'key' }
      )
      .select('key, value_json, updated_at')
      .single();

    if (error) {
      res.status(500).json({ success: false, error: { message: error.message, code: 'CONFIG_UPDATE_FAILED' } });
      return;
    }

    let revokedConsentCount = 0;
    if (typedKey === 'global_feature_flags' && !isSupportConsentFlagEnabled(parsed.data)) {
      const nowIso = new Date().toISOString();
      const { data: activeGrants } = await supabaseAdmin
        .from('support_inspection_grants')
        .select('id, business_id, expires_at')
        .is('revoked_at', null);

      const grantsToRevoke = (activeGrants || []) as Array<{
        id: string;
        business_id: string;
        expires_at: string;
      }>;

      if (grantsToRevoke.length > 0) {
        const { error: revokeError } = await supabaseAdmin
          .from('support_inspection_grants')
          .update({ revoked_at: nowIso })
          .is('revoked_at', null);

        if (revokeError) {
          res.status(500).json({
            success: false,
            error: {
              message: revokeError.message || 'Failed to revoke active support consent grants.',
              code: 'SUPPORT_REVOKE_FAILED',
            },
          });
          return;
        }

        const unexpiredGrants = grantsToRevoke.filter((g) => g.expires_at > nowIso);
        revokedConsentCount = unexpiredGrants.length;

        const clientIp = extractClientIp(req);
        const timestampIst = formatIstTimestamp(nowIso);
        for (const grant of unexpiredGrants) {
          await recordPlatformAudit(req, {
            action: 'SUPPORT_VIEW_REVOKED',
            targetType: 'BUSINESS',
            targetId: grant.business_id,
            targetBusinessId: grant.business_id,
            reason: 'Support inspection disabled globally via Platform Config',
            diffJson: {
              admin_id: req.platformAdmin!.id,
              admin_role: req.platformAdmin!.role,
              business_id: grant.business_id,
              consent_id: grant.id,
              ip_address: clientIp,
              timestamp_ist: timestampIst,
              trigger: 'GLOBAL_FLAG_DISABLED',
            },
            strict: true,
          });
        }
      }
    }

    await recordPlatformAudit(req, {
      action: 'PLATFORM_SETTING_UPDATE',
      targetType: 'SETTING',
      targetId: typedKey,
      diffJson: {
        before: prev?.value_json ?? null,
        after: parsed.data,
        ...(revokedConsentCount > 0 ? { revokedConsentCount } : {}),
      },
      strict: true,
    });

    res.status(200).json({ success: true, data: { setting: updated, revokedConsentCount } });
  } catch (err) {
    console.error('[Admin Config] Update failed:', err);
    res.status(500).json({ success: false, error: { message: 'Failed to update setting.', code: 'CONFIG_UPDATE_ERROR' } });
  }
});

/**
 * PUT /api/admin/config/businesses/:id/flags
 * SUPER_ADMIN only: sets per-business pilot feature flags.
 */
adminConfigRouter.put(
  '/businesses/:id/flags',
  requireSuperAdmin,
  async (req: Request, res: Response): Promise<void> => {
    const businessId = typeof req.params.id === 'string' ? req.params.id : '';
    const parsed = businessFlagsSchema.safeParse(req.body);
    if (!parsed.success || !businessId) {
      res.status(400).json({
        success: false,
        error: { message: 'Invalid business feature flags payload.', code: 'VALIDATION_ERROR' },
      });
      return;
    }

    try {
      for (const flag of parsed.data.flags) {
        const { error } = await supabaseAdmin.from('business_feature_flags').upsert(
          {
            business_id: businessId,
            flag_key: flag.flagKey,
            enabled: flag.enabled,
            updated_by: req.platformAdmin!.userId,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'business_id,flag_key' }
        );
        if (error) {
          res.status(500).json({ success: false, error: { message: error.message, code: 'FLAGS_UPDATE_FAILED' } });
          return;
        }
      }

      await recordPlatformAudit(req, {
        action: 'BUSINESS_FLAGS_UPDATE',
        targetType: 'BUSINESS',
        targetId: businessId,
        targetBusinessId: businessId,
        diffJson: { flags: parsed.data.flags },
        strict: true,
      });

      res.status(200).json({ success: true, data: { flags: parsed.data.flags } });
    } catch (err) {
      console.error('[Admin Config] Flags failed:', err);
      res.status(500).json({ success: false, error: { message: 'Failed to save flags.', code: 'FLAGS_ERROR' } });
    }
  }
);

/**
 * PUT /api/admin/config/businesses/:id/quotas
 * SUPER_ADMIN only: sets per-business usage caps.
 */
adminConfigRouter.put(
  '/businesses/:id/quotas',
  requireSuperAdmin,
  async (req: Request, res: Response): Promise<void> => {
    const businessId = typeof req.params.id === 'string' ? req.params.id : '';
    const parsed = businessQuotasSchema.safeParse(req.body);
    if (!parsed.success || !businessId) {
      res.status(400).json({
        success: false,
        error: { message: 'Invalid quotas payload.', code: 'VALIDATION_ERROR' },
      });
      return;
    }

    try {
      const { data: updated, error } = await supabaseAdmin
        .from('business_quotas')
        .upsert(
          {
            business_id: businessId,
            max_warehouses: parsed.data.maxWarehouses,
            max_employees: parsed.data.maxEmployees,
            max_daily_submissions: parsed.data.maxDailySubmissions,
            updated_by: req.platformAdmin!.userId,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'business_id' }
        )
        .select('*')
        .single();

      if (error) {
        res.status(500).json({ success: false, error: { message: error.message, code: 'QUOTAS_UPDATE_FAILED' } });
        return;
      }

      await recordPlatformAudit(req, {
        action: 'BUSINESS_QUOTAS_UPDATE',
        targetType: 'BUSINESS',
        targetId: businessId,
        targetBusinessId: businessId,
        diffJson: parsed.data,
        strict: true,
      });

      res.status(200).json({ success: true, data: { quotas: updated } });
    } catch (err) {
      console.error('[Admin Config] Quotas failed:', err);
      res.status(500).json({ success: false, error: { message: 'Failed to save quotas.', code: 'QUOTAS_ERROR' } });
    }
  }
);
