import { fetchWithAuth } from './api';

async function adminRequest<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const res = await fetchWithAuth(endpoint, options);
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(json?.error?.message || `Request failed: HTTP ${res.status}`);
  }
  return json.data as T;
}

export interface AdminOverviewResponse {
  metrics: {
    totalBusinesses: number;
    statusCounts: {
      ACTIVE: number;
      TRIAL: number;
      PENDING: number;
      SUSPENDED: number;
      SANDBOX: number;
    };
    activeOwners: number;
    activeEmployees: number;
    totalWarehouses: number;
    totalCommodities: number;
    submissionsLast24h: number;
    openFeedbackCount: number;
    errorsLast24h: number;
    failedRunsRecent: number;
  };
  system: {
    nodeVersion: string;
    uptimeSeconds: number;
    rssMb: number;
    heapUsedMb: number;
    dbHealthy: boolean;
    timestamp: string;
  };
  recentSchedulerRuns: Array<{
    id: string;
    frequency: string;
    trigger_type: string;
    status: string;
    duration_ms: number | null;
    created_at: string;
    business_id: string | null;
    error_summary: string | null;
  }>;
  activeIncidents: Array<{
    id: string;
    severity: string;
    title: string;
    status: string;
    dpb_notification_due_at: string;
    reported_at: string;
  }>;
}

export interface AdminBusinessListItem {
  id: string;
  name: string;
  businessType: string;
  defaultLanguage: string;
  accountStatus: 'PENDING' | 'TRIAL' | 'ACTIVE' | 'SUSPENDED';
  statusReason: string | null;
  isSandbox: boolean;
  internalNotes: string | null;
  lastActivityAt: string | null;
  createdAt: string;
  ownerName: string | null;
  ownerPhone: string | null;
  counts: {
    warehouses: number;
    employees: number;
    commodities: number;
    submissions: number;
    reports: number;
  };
  supportConsentExpiresAt: string | null;
}

export interface AdminBusinessDetailResponse {
  business: Record<string, unknown> & {
    id: string;
    name: string;
    account_status: 'PENDING' | 'TRIAL' | 'ACTIVE' | 'SUSPENDED';
    status_reason: string | null;
    is_sandbox: boolean;
    internal_notes: string | null;
  };
  members: Array<{
    id: string;
    userId: string;
    role: string;
    status: string;
    employeeCode: string | null;
    createdAt: string;
    fullName: string | null;
    phone: string | null;
  }>;
  pendingInvitesCount: number;
  subscription: Record<string, unknown> | null;
  featureFlags: Array<{ flag_key: string; enabled: boolean }>;
  quotas: {
    max_warehouses: number | null;
    max_employees: number | null;
    max_daily_submissions: number | null;
  } | null;
  activeSupportConsent: {
    id: string;
    reason: string | null;
    expires_at: string;
    created_at: string;
  } | null;
}

export interface SupportInspectResponse {
  readOnly: boolean;
  grantId: string | null;
  warehouses: Array<Record<string, unknown>>;
  commodities: Array<Record<string, unknown>>;
  warehouseAssignments: Array<{ warehouse_id: string; user_id: string }>;
  invitations: Array<Record<string, unknown>>;
  recentSubmissionsMetadata: Array<Record<string, unknown>>;
  recentReportsMetadata: Array<Record<string, unknown>>;
}

export interface PlatformAdminMember {
  id: string;
  user_id: string;
  email: string | null;
  full_name: string;
  role: 'SUPER_ADMIN' | 'PLATFORM_ADMIN';
  is_active: boolean;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export async function getAdminOverview(): Promise<AdminOverviewResponse> {
  return adminRequest<AdminOverviewResponse>('/api/admin/overview');
}

export async function getAdminBusinesses(params?: {
  q?: string;
  status?: string;
  sandbox?: boolean;
}): Promise<{ businesses: AdminBusinessListItem[]; total: number }> {
  const qs = new URLSearchParams();
  if (params?.q) qs.set('q', params.q);
  if (params?.status) qs.set('status', params.status);
  if (params?.sandbox) qs.set('sandbox', 'true');
  const query = qs.toString();
  return adminRequest(`/api/admin/businesses${query ? `?${query}` : ''}`);
}

export async function getAdminBusinessDetail(businessId: string): Promise<AdminBusinessDetailResponse> {
  return adminRequest(`/api/admin/businesses/${businessId}`);
}

export async function updateAdminBusinessStatus(
  businessId: string,
  payload: { accountStatus: 'PENDING' | 'TRIAL' | 'ACTIVE' | 'SUSPENDED'; reason: string }
): Promise<void> {
  await adminRequest(`/api/admin/businesses/${businessId}/status`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function updateAdminBusinessNotes(
  businessId: string,
  payload: { internalNotes?: string | null; isSandbox?: boolean }
): Promise<void> {
  await adminRequest(`/api/admin/businesses/${businessId}/notes`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export interface SupportViewSessionStartResponse {
  grantId: string;
  businessId: string;
  businessName: string;
  expiresAt: string;
  startedAt: string;
}

export async function startSupportViewSession(
  businessId: string
): Promise<SupportViewSessionStartResponse> {
  return adminRequest(`/api/admin/businesses/${businessId}/support-view/start`, {
    method: 'POST',
  });
}

export async function endSupportViewSession(
  businessId: string,
  grantId?: string | null
): Promise<void> {
  await adminRequest(`/api/admin/businesses/${businessId}/support-view/end`, {
    method: 'POST',
    body: JSON.stringify({ grantId: grantId ?? null }),
  });
}

export async function getAdminSupportInspect(businessId: string): Promise<SupportInspectResponse> {
  return adminRequest(`/api/admin/businesses/${businessId}/support-inspect`);
}

export async function getAdminOffboardingExport(businessId: string): Promise<Record<string, unknown>> {
  return adminRequest(`/api/admin/businesses/${businessId}/export-offboarding`);
}

export async function transferAdminBusinessOwner(
  businessId: string,
  payload: { newOwnerUserId: string; reason: string }
): Promise<void> {
  await adminRequest(`/api/admin/businesses/${businessId}/transfer-owner`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function purgeAdminBusinessWorkspace(
  businessId: string,
  payload: { confirmBusinessName: string; reason: string; deleteOrphanAuthUsers?: boolean }
): Promise<{
  purgedBusinessName: string;
  orphanUserCount: number;
  deletedAuthUsers: number;
  gstInvoicesPreserved: boolean;
}> {
  return adminRequest(`/api/admin/businesses/${businessId}/purge`, {
    method: 'DELETE',
    body: JSON.stringify(payload),
  });
}

export async function getAdminOnboardingCodes(): Promise<{ codes: Array<Record<string, unknown>> }> {
  return adminRequest('/api/admin/onboarding/codes');
}

export async function createAdminOnboardingCode(payload: {
  code: string;
  label?: string;
  maxUses: number;
  expiresAt?: string | null;
}): Promise<void> {
  await adminRequest('/api/admin/onboarding/codes', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function toggleAdminOnboardingCode(id: string, isActive: boolean): Promise<void> {
  await adminRequest(`/api/admin/onboarding/codes/${id}`, {
    method: 'PATCH',
    body: JSON.stringify({ isActive }),
  });
}

export async function getAdminOnboardingInvites(status = 'PENDING'): Promise<{
  invitations: Array<{
    id: string;
    businessId: string;
    businessName: string;
    fullName: string;
    phone: string | null;
    invitedRole: string;
    status: string;
    expiresAt: string;
    isExpired: boolean;
    createdAt: string;
  }>;
}> {
  return adminRequest(`/api/admin/onboarding/invites?status=${encodeURIComponent(status)}`);
}

export async function revokeAdminOnboardingInvite(id: string): Promise<void> {
  await adminRequest(`/api/admin/onboarding/invites/${id}/revoke`, { method: 'POST' });
}

export async function getAdminUnboardedUsers(): Promise<{
  users: Array<{
    id: string;
    email: string | null;
    createdAt: string;
    emailConfirmedAt: string | null;
    lastSignInAt: string | null;
    fullName: string | null;
  }>;
}> {
  return adminRequest('/api/admin/onboarding/unboarded-users');
}

export async function getAdminSchedulerRuns(params?: {
  frequency?: string;
  status?: string;
}): Promise<{ runs: Array<Record<string, unknown>> }> {
  const qs = new URLSearchParams();
  if (params?.frequency) qs.set('frequency', params.frequency);
  if (params?.status) qs.set('status', params.status);
  const query = qs.toString();
  return adminRequest(`/api/admin/reports/runs${query ? `?${query}` : ''}`);
}

export async function triggerAdminReportRerun(payload: {
  businessId: string;
  frequency?: 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';
}): Promise<{ businessName: string; verifiedReportCount: number; durationMs: number }> {
  return adminRequest('/api/admin/reports/rerun', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function getAdminFeedback(status?: string): Promise<{
  feedback: Array<Record<string, unknown>>;
}> {
  const qs = status ? `?status=${encodeURIComponent(status)}` : '';
  return adminRequest(`/api/admin/support/feedback${qs}`);
}

export async function updateAdminFeedbackStatus(
  id: string,
  payload: { status: 'OPEN' | 'IN_PROGRESS' | 'RESOLVED'; adminNotes?: string | null }
): Promise<void> {
  await adminRequest(`/api/admin/support/feedback/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function getAdminErrorLogs(source?: string): Promise<{
  errors: Array<Record<string, unknown>>;
}> {
  const qs = source ? `?source=${encodeURIComponent(source)}` : '';
  return adminRequest(`/api/admin/support/errors${qs}`);
}

export async function getAdminTeam(): Promise<{ admins: PlatformAdminMember[] }> {
  return adminRequest('/api/admin/team');
}

export async function addAdminTeamMember(payload: {
  email: string;
  fullName: string;
  role: 'SUPER_ADMIN' | 'PLATFORM_ADMIN';
}): Promise<{ admin: PlatformAdminMember }> {
  return adminRequest('/api/admin/team', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function updateAdminTeamMember(
  id: string,
  payload: { role?: 'SUPER_ADMIN' | 'PLATFORM_ADMIN'; isActive?: boolean; fullName?: string }
): Promise<{ admin: PlatformAdminMember }> {
  return adminRequest(`/api/admin/team/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function getAdminConfig(): Promise<{
  settings: Record<string, unknown>;
  plans: Array<Record<string, unknown>>;
}> {
  return adminRequest('/api/admin/config');
}

export async function updateAdminSetting(key: string, value: Record<string, unknown>): Promise<void> {
  await adminRequest(`/api/admin/config/${encodeURIComponent(key)}`, {
    method: 'PUT',
    body: JSON.stringify(value),
  });
}

export async function updateBusinessFlags(
  businessId: string,
  flags: Array<{ flagKey: string; enabled: boolean }>
): Promise<void> {
  await adminRequest(`/api/admin/config/businesses/${businessId}/flags`, {
    method: 'PUT',
    body: JSON.stringify({ flags }),
  });
}

export async function updateBusinessQuotas(
  businessId: string,
  quotas: {
    maxWarehouses: number | null;
    maxEmployees: number | null;
    maxDailySubmissions: number | null;
  }
): Promise<void> {
  await adminRequest(`/api/admin/config/businesses/${businessId}/quotas`, {
    method: 'PUT',
    body: JSON.stringify(quotas),
  });
}

export async function getAdminBillingOverview(): Promise<{
  plans: Array<Record<string, unknown>>;
  businesses: Array<{
    id: string;
    name: string;
    accountStatus: string;
    subscription: Record<string, unknown> | null;
  }>;
  totalCollectedInr: number;
  invoiceCount: number;
}> {
  return adminRequest('/api/admin/billing/overview');
}

export async function getAdminInvoices(): Promise<{ invoices: Array<Record<string, unknown>> }> {
  return adminRequest('/api/admin/billing/invoices');
}

export async function updateBusinessSubscription(
  businessId: string,
  payload: {
    planId: string;
    status: 'TRIAL' | 'ACTIVE' | 'GRACE' | 'EXPIRED';
    trialEndsAt?: string | null;
    currentPeriodEndsAt?: string | null;
  }
): Promise<void> {
  await adminRequest(`/api/admin/billing/businesses/${businessId}/subscription`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export async function createAdminInvoice(payload: {
  businessIdRef?: string | null;
  billingLegalName: string;
  gstin?: string | null;
  invoiceNumber: string;
  amountInr: number;
  gstAmountInr: number;
  paymentMode: 'UPI' | 'NEFT_RTGS' | 'CHEQUE' | 'CASH' | 'GATEWAY';
  referenceId?: string | null;
  periodStart: string;
  periodEnd: string;
}): Promise<void> {
  await adminRequest('/api/admin/billing/invoices', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export interface AdminAuditLogEntry {
  id: string;
  actor_user_id: string;
  actor_role: 'SUPER_ADMIN' | 'PLATFORM_ADMIN' | string;
  actor_name: string | null;
  actor_email: string | null;
  action: string;
  target_type: string;
  target_id: string | null;
  target_business_id: string | null;
  target_business_name: string | null;
  target_business_type: string | null;
  target_business_status: string | null;
  target_admin_name: string | null;
  target_admin_email: string | null;
  target_admin_role: string | null;
  reason: string | null;
  diff_json: unknown;
  ip_address: string | null;
  user_agent: string | null;
  created_at: string;
}

export interface AdminAuditLogsResponse {
  logs: AdminAuditLogEntry[];
  totalCount: number;
  limit: number;
  offset: number;
  retentionMinimumDays: number;
}

export async function getAdminAuditLogs(params?: {
  action?: string;
  targetType?: string;
  businessId?: string;
  limit?: number;
  offset?: number;
}): Promise<AdminAuditLogsResponse> {
  const qs = new URLSearchParams();
  if (params?.action) qs.set('action', params.action);
  if (params?.targetType) qs.set('targetType', params.targetType);
  if (params?.businessId) qs.set('businessId', params.businessId);
  if (params?.limit !== undefined) qs.set('limit', String(params.limit));
  if (params?.offset !== undefined) qs.set('offset', String(params.offset));
  const query = qs.toString();
  return adminRequest(`/api/admin/security/audit-logs${query ? `?${query}` : ''}`);
}

export async function getAdminIncidents(): Promise<{ incidents: Array<Record<string, unknown>> }> {
  return adminRequest('/api/admin/security/incidents');
}

export async function createAdminIncident(payload: {
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  title: string;
  summary: string;
  affectedScope: 'ALL_BUSINESSES' | 'SELECTED_BUSINESSES';
  affectedBusinessIds: string[];
  notifyOwners: boolean;
}): Promise<void> {
  await adminRequest('/api/admin/security/incidents', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function updateAdminIncident(
  id: string,
  payload: { status: 'INVESTIGATING' | 'NOTIFIED' | 'CONTAINED' | 'CLOSED'; notifyOwners?: boolean }
): Promise<void> {
  await adminRequest(`/api/admin/security/incidents/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function getAdminAnnouncements(): Promise<{
  announcements: Array<Record<string, unknown>>;
}> {
  return adminRequest('/api/admin/security/announcements');
}

export async function createAdminAnnouncement(payload: {
  titleEn: string;
  titleHi?: string;
  titleMr?: string;
  bodyEn: string;
  bodyHi?: string;
  bodyMr?: string;
  tone: 'INFO' | 'WARNING' | 'CRITICAL';
  targetRoles: Array<'OWNER' | 'EMPLOYEE'>;
  isActive: boolean;
}): Promise<void> {
  await adminRequest('/api/admin/security/announcements', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function toggleAdminAnnouncement(id: string, isActive: boolean): Promise<void> {
  await adminRequest(`/api/admin/security/announcements/${id}`, {
    method: 'PATCH',
    body: JSON.stringify({ isActive }),
  });
}

// ---------------------------------------------------------------------------
// Client Owner Consent & Feedback APIs
// ---------------------------------------------------------------------------
export interface SupportConsentGrant {
  id: string;
  reason: string | null;
  expires_at: string;
  created_at: string;
}

export async function getOwnerSupportConsent(): Promise<{
  activeGrant: SupportConsentGrant | null;
}> {
  return adminRequest('/api/support/consent');
}

export async function grantOwnerSupportConsent(payload?: {
  reason?: string;
  durationHours?: number;
}): Promise<{ activeGrant: SupportConsentGrant }> {
  return adminRequest('/api/support/consent', {
    method: 'POST',
    body: JSON.stringify(payload || {}),
  });
}

export async function revokeOwnerSupportConsent(): Promise<void> {
  await adminRequest('/api/support/consent', {
    method: 'DELETE',
  });
}

export async function submitClientFeedback(payload: {
  category: 'BUG' | 'FEATURE' | 'UX' | 'OTHER';
  message: string;
  route?: string;
  appVersion?: string;
  language?: string;
  theme?: string;
  viewport?: string;
}): Promise<void> {
  await adminRequest('/api/support/feedback', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}
