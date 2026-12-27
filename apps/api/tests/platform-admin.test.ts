import assert from 'node:assert/strict';
import test from 'node:test';
import type { Request, Response } from 'express';
import { scrubJsonPii, scrubPii } from '../src/lib/pii-scrubber.js';

function createMockRes() {
  const res: {
    statusCode: number;
    body: unknown;
    status: (code: number) => typeof res;
    json: (payload: unknown) => typeof res;
  } = {
    statusCode: 200,
    body: null,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(payload: unknown) {
      this.body = payload;
      return this;
    },
  };
  return res;
}

test('scrubPii masks Bearer tokens, secrets, emails, and Indian phone numbers while preserving UUIDs', () => {
  const sampleUuid = '5943b2b4-b99e-493b-b564-2b0e09fe5bdf';
  const raw = [
    `Error on business ${sampleUuid}:`,
    'Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.abc123.def456',
    'password=MySecret123',
    'Owner kishor.patil@mill.in (+91 9876543210 / 9876504821) failed auth',
  ].join(' ');

  const cleaned = scrubPii(raw);

  assert.ok(cleaned.includes(sampleUuid), 'UUID must remain visible for debugging');
  assert.equal(cleaned.includes('eyJhbGciOiJIUzI1NiIs'), false);
  assert.equal(cleaned.includes('MySecret123'), false);
  assert.equal(cleaned.includes('kishor.patil@mill.in'), false);
  assert.equal(cleaned.includes('9876543210'), false);
  assert.equal(cleaned.includes('9876504821'), false);
  assert.ok(cleaned.includes('[REDACTED_JWT]'));
  assert.ok(cleaned.includes('k***@mill.in'));
  assert.ok(cleaned.includes('[PHONE:**4821]'));
});

test('scrubJsonPii redacts sensitive fields and masks contact fields recursively', () => {
  const scrubbed = scrubJsonPii({
    action: 'BUSINESS_STATUS_CHANGE',
    token: 'secret-jwt-value',
    password: 'hidden',
    phone: '9876543210',
    email: 'owner@mill.co.in',
    nested: {
      apiKey: 'sb_secret_12345',
      note: 'Caller +91 9822011223 reported timeout',
    },
  }) as Record<string, unknown>;

  assert.equal(scrubbed.token, '[REDACTED]');
  assert.equal(scrubbed.password, '[REDACTED]');
  assert.equal(scrubbed.phone, '[PHONE:**3210]');
  assert.equal(scrubbed.email, 'o***@mill.co.in');
  const nested = scrubbed.nested as Record<string, unknown>;
  assert.equal(nested.apiKey, '[REDACTED]');
  assert.equal(String(nested.note).includes('9822011223'), false);
});

test('requireSuperAdmin blocks PLATFORM_ADMIN with 403 and permits SUPER_ADMIN', async () => {
  process.env.SUPABASE_SERVICE_ROLE_KEY =
    process.env.SUPABASE_SERVICE_ROLE_KEY || 'test-service-role-key';

  const { requireSuperAdmin } = await import('../src/middleware/platform-admin.js');

  // 1. PLATFORM_ADMIN blocked
  let nextCalledForOps = false;
  const resOps = createMockRes();
  requireSuperAdmin(
    {
      platformAdmin: {
        id: 'admin-1',
        userId: 'user-1',
        email: 'ops@dhaanyaos.in',
        fullName: 'Ops Support',
        role: 'PLATFORM_ADMIN',
      },
    } as unknown as Request,
    resOps as unknown as Response,
    () => {
      nextCalledForOps = true;
    }
  );
  assert.equal(nextCalledForOps, false);
  assert.equal(resOps.statusCode, 403);
  assert.equal(
    (resOps.body as { error?: { code?: string } })?.error?.code,
    'SUPER_ADMIN_REQUIRED'
  );

  // 2. SUPER_ADMIN allowed
  let nextCalledForRoot = false;
  const resRoot = createMockRes();
  requireSuperAdmin(
    {
      platformAdmin: {
        id: 'admin-0',
        userId: 'user-0',
        email: 'founder@dhaanyaos.in',
        fullName: 'Founder',
        role: 'SUPER_ADMIN',
      },
    } as unknown as Request,
    resRoot as unknown as Response,
    () => {
      nextCalledForRoot = true;
    }
  );
  assert.equal(nextCalledForRoot, true);
});

test('requireSupportConsent enforces read-only GET method before hitting DB', async () => {
  process.env.SUPABASE_SERVICE_ROLE_KEY =
    process.env.SUPABASE_SERVICE_ROLE_KEY || 'test-service-role-key';

  const { requireSupportConsent } = await import('../src/middleware/platform-admin.js');
  const guard = requireSupportConsent('id');

  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    let nextCalled = false;
    const res = createMockRes();
    await guard(
      { method, params: { id: 'biz-1' } } as unknown as Request,
      res as unknown as Response,
      () => {
        nextCalled = true;
      }
    );
    assert.equal(nextCalled, false);
    assert.equal(res.statusCode, 405);
    assert.equal(
      (res.body as { error?: { code?: string } })?.error?.code,
      'SUPPORT_INSPECTION_READ_ONLY'
    );
  }
});
