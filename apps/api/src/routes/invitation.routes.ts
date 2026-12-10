import crypto from 'node:crypto';
import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { resolveWebOrigin } from '../config/env.js';
import { requireAuth } from '../middleware/auth.js';
import { createUserSupabaseClient, supabaseAdmin } from '../lib/supabase.js';

export const invitationRouter = Router();

const INVITATION_VALIDITY_DAYS = 7;

const createEmployeeInvitationSchema = z.object({
  fullName: z
    .string({ required_error: 'Employee full name is required.' })
    .trim()
    .min(2, 'Full name must be at least 2 characters.')
    .max(100, 'Full name must not exceed 100 characters.'),
  phone: z
    .string()
    .trim()
    .optional()
    .nullable()
    .transform((val) => {
      if (!val) return null;
      const cleaned = val.replace(/[\s\-()]/g, '');
      return cleaned.length > 0 ? cleaned : null;
    })
    .refine(
      (val) => {
        if (val === null) return true;
        return /^\+?[0-9]{10,15}$/.test(val);
      },
      {
        message: 'Phone number must contain 10 to 15 digits (optional + prefix).',
      }
    ),
});

/**
 * Resolves the authenticated user's single unambiguous ACTIVE business membership.
 * Returns 409 Conflict if multiple active memberships exist, or 403 if none exist.
 */
async function resolveActiveBusinessMembership(
  token: string,
  userId: string,
  res: Response
): Promise<{ businessId: string; role: string } | null> {
  const userClient = createUserSupabaseClient(token);

  const { data: memberships, error } = await userClient
    .from('business_memberships')
    .select('id, business_id, role, status, created_at')
    .eq('user_id', userId)
    .eq('status', 'ACTIVE')
    .order('created_at', { ascending: false });

  if (error) {
    console.error('[Invitation Route] Membership lookup error:', error.message);
    res.status(500).json({
      success: false,
      error: {
        message: error.message || 'Failed to verify business membership.',
        code: 'MEMBERSHIP_LOOKUP_FAILED',
      },
    });
    return null;
  }

  if (!memberships || memberships.length === 0) {
    res.status(403).json({
      success: false,
      error: {
        message: 'No active business membership found. Please complete business onboarding first.',
        code: 'NO_ACTIVE_BUSINESS',
      },
    });
    return null;
  }

  if (memberships.length > 1) {
    res.status(409).json({
      success: false,
      error: {
        message:
          'Multiple active business memberships found. An unambiguous current business cannot be determined.',
        code: 'AMBIGUOUS_BUSINESS_MEMBERSHIP',
      },
    });
    return null;
  }

  return {
    businessId: memberships[0].business_id,
    role: memberships[0].role,
  };
}

/**
 * Builds a WhatsApp share URL using https://wa.me/ with URL-encoded prefilled text.
 * Uses the recipient phone number when provided, or a generic share link otherwise.
 */
function buildWhatsAppShareUrl(params: {
  phone: string | null;
  fullName: string;
  businessName: string;
  invitationUrl: string;
}): string {
  const message =
    `Hello ${params.fullName}, you have been invited to join ${params.businessName} on DhaanyaOS as an Employee. ` +
    `Please open this link to accept your invitation (valid for ${INVITATION_VALIDITY_DAYS} days): ${params.invitationUrl}`;

  const encodedMessage = encodeURIComponent(message);

  if (params.phone) {
    const digitsOnly = params.phone.replace(/\D/g, '');
    // Default 10-digit Indian mobile numbers to country code 91 for wa.me
    const waRecipient = digitsOnly.length === 10 ? `91${digitsOnly}` : digitsOnly;
    if (waRecipient.length > 0) {
      return `https://wa.me/${waRecipient}?text=${encodedMessage}`;
    }
  }

  return `https://wa.me/?text=${encodedMessage}`;
}

/**
 * POST /api/invitations
 * Allows an authorized OWNER or ADMIN with an ACTIVE membership to invite a new EMPLOYEE
 * without requiring an email address.
 */
invitationRouter.post('/', requireAuth, async (req: Request, res: Response): Promise<void> => {
  const token = req.token;
  const userId = req.user?.id;

  if (!token || !userId) {
    res.status(401).json({
      success: false,
      error: {
        message: 'Authentication token missing.',
        code: 'UNAUTHORIZED',
      },
    });
    return;
  }

  // 1. Validate request payload with Zod (invitedRole is always EMPLOYEE; never accepted from client)
  const validationResult = createEmployeeInvitationSchema.safeParse(req.body);
  if (!validationResult.success) {
    const issue = validationResult.error.issues[0];
    res.status(400).json({
      success: false,
      error: {
        message: issue?.message || 'Invalid invitation payload.',
        code: 'VALIDATION_ERROR',
        details: validationResult.error.format(),
      },
    });
    return;
  }

  const { fullName, phone } = validationResult.data;

  try {
    // 2. Authorize caller before calling service-role RPC
    const membership = await resolveActiveBusinessMembership(token, userId, res);
    if (!membership) return;

    const normalizedRole = (membership.role || '').toUpperCase();
    if (normalizedRole !== 'OWNER' && normalizedRole !== 'ADMIN') {
      res.status(403).json({
        success: false,
        error: {
          message: 'Only OWNER and ADMIN members can invite employees.',
          code: 'FORBIDDEN',
        },
      });
      return;
    }

    // 3. Fetch business name for the prefilled WhatsApp message
    const userClient = createUserSupabaseClient(token);
    const { data: businessRow } = await userClient
      .from('businesses')
      .select('name')
      .eq('id', membership.businessId)
      .maybeSingle();

    const businessName = businessRow?.name || 'DhaanyaOS';

    // 4. Generate cryptographically secure 32-byte URL-safe token and SHA-256 hash
    const rawToken = crypto.randomBytes(32).toString('base64url');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');

    // 5. 7-day invitation validity
    const expiresAt = new Date(
      Date.now() + INVITATION_VALIDITY_DAYS * 24 * 60 * 60 * 1000
    ).toISOString();

    // 6. Atomically create invitation + token hash via service_role RPC
    const { data: invitationId, error: rpcError } = await supabaseAdmin.rpc(
      'create_employee_invitation',
      {
        p_business_id: membership.businessId,
        p_invited_by: userId,
        p_full_name: fullName,
        p_phone: phone,
        p_token_hash: tokenHash,
        p_expires_at: expiresAt,
      }
    );

    if (rpcError || !invitationId) {
      // Log only safe metadata (never log rawToken or tokenHash)
      console.error('[Invitation Route] create_employee_invitation RPC error:', {
        code: rpcError?.code,
        message: rpcError?.message,
      });

      if (rpcError?.code === '23505') {
        res.status(409).json({
          success: false,
          error: {
            message:
              'A pending employee invitation already exists for this phone number in your business.',
            code: 'DUPLICATE_PENDING_INVITATION',
          },
        });
        return;
      }

      if (rpcError?.code === '42501') {
        res.status(403).json({
          success: false,
          error: {
            message: rpcError.message || 'You do not have permission to invite employees.',
            code: 'FORBIDDEN',
          },
        });
        return;
      }

      if (rpcError?.code === '22023') {
        res.status(400).json({
          success: false,
          error: {
            message: rpcError.message || 'Invalid invitation parameters.',
            code: 'VALIDATION_ERROR',
          },
        });
        return;
      }

      if (rpcError?.code === 'PGRST202') {
        res.status(503).json({
          success: false,
          error: {
            message:
              'Invitation RPC is missing from the PostgREST schema cache. Verify the migration is applied and reload the schema cache.',
            code: 'SCHEMA_CACHE_STALE',
          },
        });
        return;
      }

      res.status(500).json({
        success: false,
        error: {
          message: rpcError?.message || 'Failed to create employee invitation.',
          code: rpcError?.code || 'INVITATION_CREATION_FAILED',
        },
      });
      return;
    }

    // 7. Construct invitation link and WhatsApp share URL
    const webOrigin = resolveWebOrigin(req.get('origin'));
    const invitationUrl = `${webOrigin}/accept-invitation?token=${encodeURIComponent(rawToken)}`;
    const whatsappUrl = buildWhatsAppShareUrl({
      phone,
      fullName,
      businessName,
      invitationUrl,
    });

    res.status(201).json({
      success: true,
      data: {
        invitationId,
        fullName,
        invitedRole: 'EMPLOYEE',
        employeeCode: null,
        expiresAt,
        invitationUrl,
        whatsappUrl,
      },
    });
  } catch (err) {
    console.error('[Invitation Route] Unexpected error creating invitation:', {
      message: err instanceof Error ? err.message : 'Unknown error',
    });
    res.status(500).json({
      success: false,
      error: {
        message: 'Internal server error creating employee invitation.',
        code: 'INTERNAL_ERROR',
      },
    });
  }
});

/**
 * Normalizes a phone number string into canonical digits (defaulting 10-digit Indian numbers to 91 prefix).
 */
function normalizePhoneDigits(rawPhone: string): string {
  const digits = rawPhone.replace(/\D/g, '');
  if (digits.length === 10) {
    return `91${digits}`;
  }
  return digits;
}

/**
 * Deterministic internal Supabase Auth email identifier for employees logging in with phone + password
 * without requiring Phone Auth / SMS OTP verification.
 */
function buildEmployeeAuthEmail(normalizedDigits: string): string {
  return `emp.${normalizedDigits}@auth.dhaanyaos.internal`;
}

const acceptInvitationSchema = z.object({
  token: z
    .string({ required_error: 'Invitation token is required.' })
    .trim()
    .min(16, 'Invalid invitation token.'),
  password: z
    .string({ required_error: 'Password is required.' })
    .min(6, 'Password must be at least 6 characters long.')
    .max(128, 'Password must not exceed 128 characters.'),
  phone: z
    .string()
    .trim()
    .optional()
    .nullable()
    .transform((val) => {
      if (!val) return null;
      const cleaned = val.replace(/[\s\-()]/g, '');
      return cleaned.length > 0 ? cleaned : null;
    })
    .refine(
      (val) => {
        if (val === null) return true;
        return /^\+?[0-9]{10,15}$/.test(val);
      },
      {
        message: 'Mobile number must contain 10 to 15 digits (optional + prefix).',
      }
    ),
});

async function lookupInvitationByToken(rawToken: string) {
  const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');

  const { data: secretRow, error: secretError } = await supabaseAdmin
    .from('business_invitation_secrets')
    .select('invitation_id')
    .eq('token_hash', tokenHash)
    .maybeSingle();

  if (secretError || !secretRow?.invitation_id) {
    return { tokenHash, invitation: null, businessName: null, error: secretError };
  }

  const { data: inv, error: invError } = await supabaseAdmin
    .from('business_invitations')
    .select('id, business_id, full_name, phone, invited_role, status, expires_at')
    .eq('id', secretRow.invitation_id)
    .maybeSingle();

  if (invError || !inv) {
    return { tokenHash, invitation: null, businessName: null, error: invError };
  }

  const { data: businessRow } = await supabaseAdmin
    .from('businesses')
    .select('name')
    .eq('id', inv.business_id)
    .maybeSingle();

  return {
    tokenHash,
    invitation: inv,
    businessName: businessRow?.name || 'DhaanyaOS',
    error: null,
  };
}

/**
 * GET /api/invitations/verify?token=<raw-token>
 * Public endpoint to validate an employee invitation token before account setup.
 */
invitationRouter.get('/verify', async (req: Request, res: Response): Promise<void> => {
  const rawToken = typeof req.query.token === 'string' ? req.query.token.trim() : '';

  if (!rawToken || rawToken.length < 16) {
    res.status(400).json({
      success: false,
      error: {
        message: 'A valid invitation token is required.',
        code: 'INVALID_TOKEN',
      },
    });
    return;
  }

  try {
    const { invitation, businessName } = await lookupInvitationByToken(rawToken);

    if (!invitation) {
      res.status(404).json({
        success: false,
        error: {
          message: 'This invitation link is invalid or could not be found.',
          code: 'INVITATION_NOT_FOUND',
        },
      });
      return;
    }

    if ((invitation.invited_role || '').toUpperCase() !== 'EMPLOYEE') {
      res.status(403).json({
        success: false,
        error: {
          message: 'This invitation cannot be accepted through the employee portal.',
          code: 'FORBIDDEN',
        },
      });
      return;
    }

    if ((invitation.status || '').toUpperCase() !== 'PENDING') {
      res.status(410).json({
        success: false,
        error: {
          message: 'This invitation has already been accepted or is no longer active.',
          code: 'INVITATION_ALREADY_USED',
        },
      });
      return;
    }

    if (new Date(invitation.expires_at).getTime() <= Date.now()) {
      res.status(410).json({
        success: false,
        error: {
          message: 'This invitation link has expired. Please ask your business owner for a new invitation.',
          code: 'INVITATION_EXPIRED',
        },
      });
      return;
    }

    res.status(200).json({
      success: true,
      data: {
        fullName: invitation.full_name,
        businessName,
        invitedRole: 'EMPLOYEE',
        expiresAt: invitation.expires_at,
        hasPhone: Boolean(invitation.phone && String(invitation.phone).trim().length > 0),
        phone: invitation.phone || null,
      },
    });
  } catch (err) {
    console.error('[Invitation Route] Error verifying invitation:', {
      message: err instanceof Error ? err.message : 'Unknown error',
    });
    res.status(500).json({
      success: false,
      error: {
        message: 'Failed to verify invitation.',
        code: 'INTERNAL_ERROR',
      },
    });
  }
});

/**
 * POST /api/invitations/accept
 * Public endpoint to activate a single-use employee invitation, set password,
 * create the Auth identity (without phone_confirm=true), and atomically create the EMPLOYEE membership.
 */
invitationRouter.post('/accept', async (req: Request, res: Response): Promise<void> => {
  const parsed = acceptInvitationSchema.safeParse(req.body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    res.status(400).json({
      success: false,
      error: {
        message: issue?.message || 'Invalid acceptance payload.',
        code: 'VALIDATION_ERROR',
        details: parsed.error.format(),
      },
    });
    return;
  }

  const { token: rawToken, password, phone: submittedPhone } = parsed.data;

  try {
    // 1. Pre-validate invitation via SHA-256 hash
    const { tokenHash, invitation, businessName } = await lookupInvitationByToken(rawToken);

    if (!invitation) {
      res.status(404).json({
        success: false,
        error: {
          message: 'This invitation link is invalid or could not be found.',
          code: 'INVITATION_NOT_FOUND',
        },
      });
      return;
    }

    if ((invitation.invited_role || '').toUpperCase() !== 'EMPLOYEE') {
      res.status(403).json({
        success: false,
        error: {
          message: 'Only employee invitations can be accepted here.',
          code: 'FORBIDDEN',
        },
      });
      return;
    }

    if ((invitation.status || '').toUpperCase() !== 'PENDING') {
      res.status(410).json({
        success: false,
        error: {
          message: 'This invitation has already been accepted or revoked.',
          code: 'INVITATION_ALREADY_USED',
        },
      });
      return;
    }

    if (new Date(invitation.expires_at).getTime() <= Date.now()) {
      res.status(410).json({
        success: false,
        error: {
          message: 'This invitation link has expired.',
          code: 'INVITATION_EXPIRED',
        },
      });
      return;
    }

    // 2. Enforce phone rule: owner-supplied phone cannot be replaced
    const existingPhone = invitation.phone ? String(invitation.phone).trim() : '';
    let finalPhone = '';

    if (existingPhone.length > 0) {
      if (
        submittedPhone &&
        normalizePhoneDigits(submittedPhone) !== normalizePhoneDigits(existingPhone)
      ) {
        res.status(403).json({
          success: false,
          error: {
            message: 'The mobile number provided by the business owner cannot be changed.',
            code: 'PHONE_IMMUTABLE',
          },
        });
        return;
      }
      finalPhone = existingPhone;
    } else {
      if (!submittedPhone) {
        res.status(400).json({
          success: false,
          error: {
            message: 'Mobile number is required to activate your account.',
            code: 'PHONE_REQUIRED',
          },
        });
        return;
      }
      finalPhone = submittedPhone;
    }

    const normalizedDigits = normalizePhoneDigits(finalPhone);
    if (normalizedDigits.length < 10 || normalizedDigits.length > 15) {
      res.status(400).json({
        success: false,
        error: {
          message: 'Please provide a valid 10 to 15 digit mobile number.',
          code: 'VALIDATION_ERROR',
        },
      });
      return;
    }

    const internalAuthEmail = buildEmployeeAuthEmail(normalizedDigits);

    // 3. Create Supabase Auth user (no phone_confirm=true; phone stored as unverified metadata)
    const { data: createdAuth, error: createAuthError } = await supabaseAdmin.auth.admin.createUser({
      email: internalAuthEmail,
      password,
      email_confirm: true,
      user_metadata: {
        full_name: invitation.full_name,
        phone: finalPhone,
        auth_type: 'EMPLOYEE_PHONE',
      },
    });

    if (createAuthError || !createdAuth?.user) {
      const msg = createAuthError?.message || 'Failed to create employee account.';
      const isDuplicateUser =
        msg.toLowerCase().includes('already') || msg.toLowerCase().includes('exists');

      res.status(isDuplicateUser ? 409 : 400).json({
        success: false,
        error: {
          message: isDuplicateUser
            ? 'An account with this mobile number already exists. Please sign in with your mobile number and password.'
            : msg,
          code: isDuplicateUser ? 'ACCOUNT_ALREADY_EXISTS' : 'AUTH_USER_CREATION_FAILED',
        },
      });
      return;
    }

    const createdUserId = createdAuth.user.id;

    // 4. Atomically accept invitation and create EMPLOYEE membership (with compensating rollback)
    const { data: acceptRows, error: rpcError } = await supabaseAdmin.rpc(
      'accept_employee_invitation',
      {
        p_token_hash: tokenHash,
        p_user_id: createdUserId,
        p_phone: finalPhone,
      }
    );

    if (rpcError) {
      // Compensating rollback: remove the newly created Auth user so no orphaned account remains
      await supabaseAdmin.auth.admin.deleteUser(createdUserId).catch((rollbackErr) => {
        console.error('[Invitation Accept] Compensating deleteUser rollback failed:', {
          userId: createdUserId,
          message: rollbackErr instanceof Error ? rollbackErr.message : 'Unknown error',
        });
      });

      console.error('[Invitation Accept] accept_employee_invitation RPC error:', {
        code: rpcError.code,
        message: rpcError.message,
      });

      if (rpcError.code === 'PGRST202') {
        res.status(503).json({
          success: false,
          error: {
            message:
              'Acceptance RPC is missing from the PostgREST schema cache. Please apply the acceptance SQL migration.',
            code: 'SCHEMA_CACHE_STALE',
          },
        });
        return;
      }

      if (rpcError.code === '42501') {
        res.status(410).json({
          success: false,
          error: {
            message: rpcError.message || 'Invitation is no longer valid.',
            code: 'INVITATION_INVALID',
          },
        });
        return;
      }

      if (rpcError.code === '23505') {
        res.status(409).json({
          success: false,
          error: {
            message: rpcError.message || 'Membership already exists.',
            code: 'MEMBERSHIP_ALREADY_EXISTS',
          },
        });
        return;
      }

      res.status(400).json({
        success: false,
        error: {
          message: rpcError.message || 'Failed to accept invitation.',
          code: rpcError.code || 'INVITATION_ACCEPT_FAILED',
        },
      });
      return;
    }

    const acceptedRow = Array.isArray(acceptRows) ? acceptRows[0] : acceptRows;

    res.status(201).json({
      success: true,
      data: {
        fullName: acceptedRow?.full_name || invitation.full_name,
        businessName,
        employeeCode: acceptedRow?.employee_code || null,
        phone: finalPhone,
        authEmail: internalAuthEmail,
      },
    });
  } catch (err) {
    console.error('[Invitation Accept] Unexpected error:', {
      message: err instanceof Error ? err.message : 'Unknown error',
    });
    res.status(500).json({
      success: false,
      error: {
        message: 'Internal server error accepting employee invitation.',
        code: 'INTERNAL_ERROR',
      },
    });
  }
});
