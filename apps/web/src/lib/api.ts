import { supabase, isInvalidAuthSessionError, clearLocalAuthSession } from './supabase';
import { reportBackendStatus } from './backendStatus';
import { fetchWithSwrCache, invalidateQueryTags, peekQueryCache } from './queryCache';
import { clearSupportSession, getSupportSession } from './supportMode';

export type BusinessType = 'DAL_MILL' | 'TRADING' | 'BOTH';
export type BusinessLanguage = 'en' | 'hi' | 'mr';

export interface BusinessData {
  id: string;
  name: string;
  businessType: BusinessType;
  defaultLanguage: BusinessLanguage;
  role: string;
  employeeCode?: string | null;
  accountStatus?: 'PENDING' | 'TRIAL' | 'ACTIVE' | 'SUSPENDED' | string;
  statusReason?: string | null;
}

export interface PlatformAdminSummary {
  role: 'SUPER_ADMIN' | 'PLATFORM_ADMIN';
  fullName: string;
  email: string | null;
}

export interface BusinessBillingSummary {
  assigned: boolean;
  status: 'TRIAL' | 'ACTIVE' | 'GRACE' | 'EXPIRED' | null;
  planCode: string | null;
  planName: string | null;
  priceInrMonthly: number | null;
  trialEndsAt: string | null;
  currentPeriodEndsAt: string | null;
}

export interface BusinessBillingDetailResponse {
  business: {
    id: string;
    name: string;
    accountStatus: string;
    statusReason: string | null;
  };
  subscription: {
    assigned: boolean;
    status: 'TRIAL' | 'ACTIVE' | 'GRACE' | 'EXPIRED' | null;
    trialEndsAt: string | null;
    currentPeriodEndsAt: string | null;
    updatedAt: string | null;
    plan: {
      id: string;
      code: string;
      name: string;
      priceInrMonthly: number;
      maxWarehouses: number | null;
      maxEmployees: number | null;
      isActive: boolean;
    } | null;
  };
  limits: {
    maxWarehouses: number | null;
    maxEmployees: number | null;
    maxDailySubmissions: number | null;
  };
  usage: {
    warehouses: number;
    employees: number;
  };
  invoices: Array<{
    id: string;
    invoiceNumber: string;
    billingLegalName: string;
    gstin: string | null;
    amountInr: number;
    gstAmountInr: number;
    totalAmountInr: number;
    paymentMode: string;
    referenceId: string | null;
    paidAt: string;
    periodStart: string;
    periodEnd: string;
    retainUntil: string;
  }>;
}

export interface BusinessStatusResponse {
  hasBusiness: boolean;
  isSupportInspection?: boolean;
  supportInspection?: {
    grantId: string | null;
    businessId: string;
    businessName: string;
    expiresAt: string | null;
  };
  activeSupportConsent?: {
    id: string;
    reason: string | null;
    expiresAt: string;
    createdAt: string;
  } | null;
  billingSummary?: BusinessBillingSummary | null;
  business: BusinessData | null;
  platformAdmin?: PlatformAdminSummary | null;
}

export interface PlatformNoticeResponse {
  onboardingGate: {
    requireCode: boolean;
    publicRegistrationEnabled: boolean;
  };
  maintenanceMode: {
    enabled: boolean;
    message: string;
    minAppVersion: string;
  };
  grievanceOfficer: {
    name?: string;
    email?: string;
    designation?: string;
  } | null;
  globalFlags: {
    clientFeedback: boolean;
    supportConsentToggle: boolean;
  };
  announcements: Array<{
    id: string;
    title_i18n: Record<string, string>;
    body_i18n: Record<string, string>;
    tone: 'INFO' | 'WARNING' | 'CRITICAL';
    created_at: string;
  }>;
  securityNotices: Array<{
    id: string;
    severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
    title: string;
    summary: string;
    notifiedAt: string | null;
  }>;
}

export interface AssignedEmployeeSummary {
  userId: string;
  fullName: string;
  employeeCode: string | null;
}

export interface Warehouse {
  id: string;
  businessId: string;
  warehouseCode: string;
  name: string;
  address: string | null;
  city: string | null;
  state: string | null;
  storageFocus: string | null;
  totalCapacityKg: number | null;
  status: string;
  createdAt: string;
  updatedAt: string;
  assignedEmployees?: AssignedEmployeeSummary[];
  assignedEmployeeCount?: number;
  assignedCommodityCount?: number;
}

export interface WarehousePayload {
  name: string;
  address?: string;
  city?: string;
  state?: string;
  storageFocus?: string;
  totalCapacityKg?: number | null;
}

export interface CreateEmployeeInvitationPayload {
  fullName: string;
  phone?: string;
}

export interface EmployeeInvitationResult {
  invitationId: string;
  fullName: string;
  invitedRole: 'EMPLOYEE';
  employeeCode: string | null;
  expiresAt: string;
  invitationUrl: string;
  whatsappUrl: string;
}

export interface VerifyInvitationResult {
  fullName: string;
  businessName: string;
  invitedRole: 'EMPLOYEE';
  expiresAt: string;
  hasPhone: boolean;
  phone: string | null;
}

export interface AcceptInvitationPayload {
  token: string;
  password: string;
  phone?: string;
}

export interface AcceptInvitationResult {
  fullName: string;
  businessName: string;
  employeeCode: string | null;
  phone: string;
  authEmail: string;
}

export interface EmployeeWarehouseSummary {
  id: string;
  name: string;
  warehouseCode: string;
}

export interface ActiveEmployee {
  membershipId: string;
  userId: string;
  employeeCode: string | null;
  fullName: string;
  phone: string | null;
  role: string;
  status: string;
  joinedAt: string;
  warehouses: EmployeeWarehouseSummary[];
}

export interface PendingInvitation {
  id: string;
  fullName: string;
  phone: string | null;
  invitedRole: string;
  status: string;
  expiresAt: string;
  createdAt: string;
}

export interface EmployeesListResponse {
  employees: ActiveEmployee[];
  pendingInvitations: PendingInvitation[];
  role?: string;
}

export interface BusinessCommodity {
  id: string;
  businessId: string;
  name: string;
  isActive: boolean;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface WarehouseCommodity {
  assignmentId: string;
  commodityId: string;
  warehouseId: string;
  name: string;
  isActive: boolean;
  assignedAt: string;
}

const API_BASE_URL = (import.meta.env.VITE_API_URL || '').trim().replace(/\/+$/, '');

/**
 * Ping the DhaanyaOS Express API health endpoint to check if the backend is awake.
 */
export async function checkSystemHealth(signal?: AbortSignal): Promise<boolean> {
  try {
    const res = await fetch(`${API_BASE_URL}/api/health`, {
      method: 'GET',
      cache: 'no-store',
      signal,
    });
    if (!res.ok) {
      reportBackendStatus('offline');
      return false;
    }
    const json = await res.json().catch(() => null);
    const healthy = Boolean(json?.success);
    reportBackendStatus(healthy ? 'online' : 'offline');
    return healthy;
  } catch (err) {
    if (!(err instanceof DOMException && err.name === 'AbortError')) {
      reportBackendStatus('offline');
    }
    return false;
  }
}

function shouldAttachSupportHeader(url: string): boolean {
  try {
    const pathname = new URL(url, window.location.origin).pathname;
    if (
      pathname.startsWith('/api/admin') ||
      pathname === '/api/health' ||
      pathname === '/api/platform-notice'
    ) {
      return false;
    }
    return pathname.startsWith('/api/');
  } catch {
    return false;
  }
}

async function performAuthFetch(
  url: string,
  options: RequestInit,
  token?: string
): Promise<Response> {
  const headers = new Headers(options.headers || {});
  headers.set('Content-Type', 'application/json');
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const supportSession = getSupportSession();
  const attachedSupportHeader = Boolean(supportSession && shouldAttachSupportHeader(url));
  if (attachedSupportHeader && supportSession) {
    headers.set('X-Support-Business-Id', supportSession.businessId);
  }

  try {
    const res = await fetch(url, {
      ...options,
      headers,
    });
    if (res.status === 502 || res.status === 503 || res.status === 504) {
      reportBackendStatus('offline');
    } else {
      reportBackendStatus('online');
    }

    if (res.status === 403 && attachedSupportHeader) {
      const errBody = await res.clone().json().catch(() => null);
      if (errBody?.error?.code === 'SUPPORT_CONSENT_REQUIRED') {
        clearSupportSession(
          'Support inspection ended automatically because Business Owner consent expired or was revoked.'
        );
      }
    }

    return res;
  } catch (err) {
    if (!options.signal?.aborted) {
      reportBackendStatus('offline');
    }
    throw err;
  }
}

/**
 * Helper to make authenticated requests to the DhaanyaOS Express API.
 * Attempts a single token refresh on 401 and clears the local session if auth is missing/expired.
 */
export async function fetchWithAuth(endpoint: string, options: RequestInit = {}): Promise<Response> {
  const url = endpoint.startsWith('http') ? endpoint : `${API_BASE_URL}${endpoint}`;

  const { data, error } = await supabase.auth.getSession();
  let token = data.session?.access_token;

  if (error || !token) {
    const { data: refreshed, error: refreshError } = await supabase.auth.refreshSession();
    if (!refreshError && refreshed.session?.access_token) {
      token = refreshed.session.access_token;
    } else {
      await clearLocalAuthSession();
    }
  }

  const res = await performAuthFetch(url, options, token);
  if (res.status !== 401) {
    return res;
  }

  const errBody = await res.clone().json().catch(() => null);
  const errMessage: string | undefined = errBody?.error?.message;

  const { data: refreshed, error: refreshError } = await supabase.auth.refreshSession();
  if (!refreshError && refreshed.session?.access_token && refreshed.session.access_token !== token) {
    const retryRes = await performAuthFetch(url, options, refreshed.session.access_token);
    if (retryRes.status !== 401) {
      return retryRes;
    }
  }

  if (res.status === 401 || isInvalidAuthSessionError(errMessage)) {
    await clearLocalAuthSession();
  }

  return res;
}

const BUSINESS_CACHE_KEY = 'business:current';
const WAREHOUSES_CACHE_KEY = 'warehouses:list';
const EMPLOYEES_CACHE_KEY = 'employees:list';
const LANGUAGE_PREF_CACHE_KEY = 'preferences:language';

const BUSINESS_STALE_MS = 120_000;
const ENTITY_STALE_MS = 60_000;
const STOCK_STALE_MS = 20_000;
const SUBMISSIONS_STALE_MS = 15_000;
const REPORTS_STALE_MS = 30_000;

export function peekCachedCurrentBusiness(): BusinessStatusResponse | undefined {
  return peekQueryCache<BusinessStatusResponse>(BUSINESS_CACHE_KEY);
}

/**
 * Fetch the authenticated user's current business profile
 */
export async function getCurrentBusiness(options?: {
  forceRefresh?: boolean;
}): Promise<BusinessStatusResponse> {
  return fetchWithSwrCache(
    BUSINESS_CACHE_KEY,
    async () => {
      const res = await fetchWithAuth('/api/businesses/current', {
        method: 'GET',
      });

      if (!res.ok) {
        const errorJson = await res.json().catch(() => ({}));
        throw new Error(
          errorJson?.error?.message || `Failed to fetch business status: HTTP ${res.status}`
        );
      }

      const json = await res.json();
      return json.data as BusinessStatusResponse;
    },
    {
      tags: ['business'],
      staleTimeMs: BUSINESS_STALE_MS,
      forceRefresh: options?.forceRefresh,
    }
  );
}

/**
 * Retrieve the Owner's business billing plan, limits/usage, and GST invoice ledger
 */
export async function getBusinessBilling(): Promise<BusinessBillingDetailResponse> {
  const res = await fetchWithAuth('/api/businesses/billing', {
    method: 'GET',
  });

  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(
      json?.error?.message || `Failed to fetch billing plan status: HTTP ${res.status}`
    );
  }

  return json.data as BusinessBillingDetailResponse;
}

/**
 * Create a new business with the authenticated user as owner
 */
export async function createBusiness(payload: {
  name: string;
  businessType: BusinessType;
  defaultLanguage: BusinessLanguage;
  onboardingCode?: string;
}): Promise<{ businessId: string }> {
  const res = await fetchWithAuth('/api/businesses', {
    method: 'POST',
    body: JSON.stringify(payload),
  });

  const json = await res.json().catch(() => ({}));

  if (!res.ok) {
    throw new Error(json?.error?.message || `Failed to create business: HTTP ${res.status}`);
  }

  invalidateQueryTags('business', 'warehouses', 'employees', 'commodities', 'stock:overview');
  const businessId = json?.data?.businessId || json?.businessId;
  return { businessId };
}

/**
 * Fetch public/authenticated platform notice, maintenance state, and Grievance Officer info.
 */
export async function getPlatformNotice(): Promise<PlatformNoticeResponse> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  const headers: Record<string, string> = {};
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(`${API_BASE_URL}/api/platform-notice`, {
    method: 'GET',
    headers,
    cache: 'no-store',
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json?.data) {
    throw new Error(json?.error?.message || 'Failed to load platform notice.');
  }
  return json.data as PlatformNoticeResponse;
}

export function peekCachedWarehouses(): { warehouses: Warehouse[]; role?: string } | undefined {
  return peekQueryCache<{ warehouses: Warehouse[]; role?: string }>(WAREHOUSES_CACHE_KEY);
}

/**
 * Fetch all warehouses for the authenticated user's active business
 */
export async function getWarehouses(options?: {
  forceRefresh?: boolean;
}): Promise<{ warehouses: Warehouse[]; role?: string }> {
  return fetchWithSwrCache(
    WAREHOUSES_CACHE_KEY,
    async () => {
      const res = await fetchWithAuth('/api/warehouses', {
        method: 'GET',
      });

      const json = await res.json().catch(() => ({}));

      if (!res.ok) {
        throw new Error(json?.error?.message || `Failed to load warehouses: HTTP ${res.status}`);
      }

      return {
        warehouses: json?.data?.warehouses || [],
        role: json?.data?.role,
      };
    },
    {
      tags: ['warehouses'],
      staleTimeMs: ENTITY_STALE_MS,
      forceRefresh: options?.forceRefresh,
    }
  );
}

export function peekCachedWarehouseById(
  warehouseId: string
): { warehouse: Warehouse; role?: string } | undefined {
  return peekQueryCache<{ warehouse: Warehouse; role?: string }>(`warehouses:detail:${warehouseId}`);
}

/**
 * Fetch a single warehouse by ID (for employees, backend enforces active warehouse assignment)
 */
export async function getWarehouseById(
  warehouseId: string,
  options?: { forceRefresh?: boolean }
): Promise<{ warehouse: Warehouse; role?: string }> {
  return fetchWithSwrCache(
    `warehouses:detail:${warehouseId}`,
    async () => {
      const res = await fetchWithAuth(`/api/warehouses/${encodeURIComponent(warehouseId)}`, {
        method: 'GET',
      });

      const json = await res.json().catch(() => ({}));

      if (!res.ok) {
        const err = new Error(
          json?.error?.message || `Failed to load warehouse: HTTP ${res.status}`
        ) as Error & { code?: string; status?: number };
        err.code = json?.error?.code;
        err.status = res.status;
        throw err;
      }

      return {
        warehouse: json?.data?.warehouse,
        role: json?.data?.role,
      };
    },
    {
      tags: ['warehouses'],
      staleTimeMs: ENTITY_STALE_MS,
      forceRefresh: options?.forceRefresh,
    }
  );
}

/**
 * Create a new warehouse (OWNER or ADMIN only; warehouseCode is auto-generated)
 */
export async function createWarehouse(payload: WarehousePayload): Promise<Warehouse> {
  const res = await fetchWithAuth('/api/warehouses', {
    method: 'POST',
    body: JSON.stringify(payload),
  });

  const json = await res.json().catch(() => ({}));

  if (!res.ok) {
    const err = new Error(json?.error?.message || `Failed to create warehouse: HTTP ${res.status}`) as Error & {
      code?: string;
      status?: number;
    };
    err.code = json?.error?.code;
    err.status = res.status;
    throw err;
  }

  invalidateQueryTags('warehouses', 'stock:overview', 'stock:reports');
  return json?.data?.warehouse;
}

/**
 * Update an existing warehouse's mutable details (OWNER or ADMIN only)
 */
export async function updateWarehouse(id: string, payload: WarehousePayload): Promise<Warehouse> {
  const res = await fetchWithAuth(`/api/warehouses/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });

  const json = await res.json().catch(() => ({}));

  if (!res.ok) {
    const err = new Error(json?.error?.message || `Failed to update warehouse: HTTP ${res.status}`) as Error & {
      code?: string;
      status?: number;
    };
    err.code = json?.error?.code;
    err.status = res.status;
    throw err;
  }

  invalidateQueryTags('warehouses', 'stock:overview', 'stock:reports');
  return json?.data?.warehouse;
}

/**
 * Fetch the authenticated user's explicit preferred_language from user_profiles
 */
export async function getUserLanguagePreference(): Promise<BusinessLanguage | null> {
  return fetchWithSwrCache(
    LANGUAGE_PREF_CACHE_KEY,
    async () => {
      const res = await fetchWithAuth('/api/auth/preferences', {
        method: 'GET',
      });

      if (!res.ok) {
        return null;
      }

      const json = await res.json().catch(() => ({}));
      const lang = json?.data?.preferredLanguage;
      return lang === 'en' || lang === 'hi' || lang === 'mr' ? lang : null;
    },
    {
      tags: ['preferences'],
      staleTimeMs: 300_000,
    }
  );
}

/**
 * Persist the authenticated user's preferred_language to user_profiles
 */
export async function saveUserLanguagePreference(preferredLanguage: BusinessLanguage): Promise<void> {
  const res = await fetchWithAuth('/api/auth/preferences', {
    method: 'PATCH',
    body: JSON.stringify({ preferredLanguage }),
  });

  if (!res.ok) {
    const json = await res.json().catch(() => ({}));
    throw new Error(json?.error?.message || `Failed to save language preference: HTTP ${res.status}`);
  }

  invalidateQueryTags('preferences');
}

/**
 * Create a pending EMPLOYEE invitation (OWNER or ADMIN only)
 */
export async function createEmployeeInvitation(
  payload: CreateEmployeeInvitationPayload
): Promise<EmployeeInvitationResult> {
  const res = await fetchWithAuth('/api/invitations', {
    method: 'POST',
    body: JSON.stringify(payload),
  });

  const json = await res.json().catch(() => ({}));

  if (!res.ok) {
    const err = new Error(
      json?.error?.message || `Failed to send employee invitation: HTTP ${res.status}`
    ) as Error & {
      code?: string;
      status?: number;
    };
    err.code = json?.error?.code;
    err.status = res.status;
    throw err;
  }

  invalidateQueryTags('employees');
  return json.data;
}

/**
 * Verify a public employee invitation token before acceptance
 */
export async function verifyEmployeeInvitation(token: string): Promise<VerifyInvitationResult> {
  const url = `${API_BASE_URL}/api/invitations/verify?token=${encodeURIComponent(token)}`;
  const res = await fetch(url, {
    method: 'GET',
    headers: { 'Content-Type': 'application/json' },
  });

  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(
      json?.error?.message || `Failed to verify invitation: HTTP ${res.status}`
    ) as Error & { code?: string; status?: number };
    err.code = json?.error?.code;
    err.status = res.status;
    throw err;
  }

  return json.data;
}

/**
 * Accept a single-use employee invitation and create the employee's account
 */
export async function acceptEmployeeInvitation(
  payload: AcceptInvitationPayload
): Promise<AcceptInvitationResult> {
  const url = `${API_BASE_URL}/api/invitations/accept`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(
      json?.error?.message || `Failed to accept invitation: HTTP ${res.status}`
    ) as Error & { code?: string; status?: number };
    err.code = json?.error?.code;
    err.status = res.status;
    throw err;
  }

  return json.data;
}

export function peekCachedEmployees(): EmployeesListResponse | undefined {
  return peekQueryCache<EmployeesListResponse>(EMPLOYEES_CACHE_KEY);
}

/**
 * Fetch active EMPLOYEE memberships and pending invitations for the current business (OWNER/ADMIN only)
 */
export async function getEmployees(options?: {
  forceRefresh?: boolean;
}): Promise<EmployeesListResponse> {
  return fetchWithSwrCache(
    EMPLOYEES_CACHE_KEY,
    async () => {
      const res = await fetchWithAuth('/api/employees', {
        method: 'GET',
      });

      const json = await res.json().catch(() => ({}));

      if (!res.ok) {
        throw new Error(json?.error?.message || `Failed to load employees: HTTP ${res.status}`);
      }

      return {
        employees: json?.data?.employees || [],
        pendingInvitations: json?.data?.pendingInvitations || [],
        role: json?.data?.role,
      };
    },
    {
      tags: ['employees'],
      staleTimeMs: ENTITY_STALE_MS,
      forceRefresh: options?.forceRefresh,
    }
  );
}

/**
 * Update an active employee's assigned warehouses (OWNER/ADMIN only)
 */
export async function updateEmployeeWarehouses(
  employeeUserId: string,
  warehouseIds: string[]
): Promise<{ userId: string; warehouseIds: string[] }> {
  const res = await fetchWithAuth(
    `/api/employees/${encodeURIComponent(employeeUserId)}/warehouses`,
    {
      method: 'PUT',
      body: JSON.stringify({ warehouseIds }),
    }
  );

  const json = await res.json().catch(() => ({}));

  if (!res.ok) {
    const err = new Error(
      json?.error?.message || `Failed to update warehouse assignments: HTTP ${res.status}`
    ) as Error & { code?: string; status?: number };
    err.code = json?.error?.code;
    err.status = res.status;
    throw err;
  }

  invalidateQueryTags('employees', 'warehouses', 'stock:overview');
  return json.data;
}

function buildCommoditiesQueryString(
  search?: string,
  options?: { activeOnly?: boolean }
): string {
  const params = new URLSearchParams();
  const trimmed = search?.trim() || '';
  if (trimmed) {
    params.set('search', trimmed);
  }
  if (options?.activeOnly) {
    params.set('activeOnly', 'true');
  }
  return params.toString();
}

export function peekCachedCommodities(
  search?: string,
  options?: { activeOnly?: boolean }
): { commodities: BusinessCommodity[]; role?: string } | undefined {
  const qs = buildCommoditiesQueryString(search, options);
  return peekQueryCache<{ commodities: BusinessCommodity[]; role?: string }>(
    `commodities:list:${qs}`
  );
}

/**
 * Fetch business-wide commodity catalogue (with optional name search and activeOnly filter)
 */
export async function getCommodities(
  search?: string,
  options?: { activeOnly?: boolean; forceRefresh?: boolean }
): Promise<{ commodities: BusinessCommodity[]; role?: string }> {
  const qs = buildCommoditiesQueryString(search, options);
  const query = qs ? `?${qs}` : '';
  return fetchWithSwrCache(
    `commodities:list:${qs}`,
    async () => {
      const res = await fetchWithAuth(`/api/commodities${query}`, {
        method: 'GET',
      });

      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json?.error?.message || `Failed to load commodities: HTTP ${res.status}`);
      }

      return {
        commodities: json?.data?.commodities || [],
        role: json?.data?.role,
      };
    },
    {
      tags: ['commodities'],
      staleTimeMs: ENTITY_STALE_MS,
      forceRefresh: options?.forceRefresh,
    }
  );
}

export function peekCachedWarehouseCommodities(
  warehouseId: string
): { warehouseId: string; commodities: WarehouseCommodity[] } | undefined {
  return peekQueryCache<{ warehouseId: string; commodities: WarehouseCommodity[] }>(
    `warehouses:commodities:${warehouseId}`
  );
}

/**
 * Fetch commodities assigned to a specific warehouse
 */
export async function getWarehouseCommodities(
  warehouseId: string,
  options?: { forceRefresh?: boolean }
): Promise<{ warehouseId: string; commodities: WarehouseCommodity[] }> {
  return fetchWithSwrCache(
    `warehouses:commodities:${warehouseId}`,
    async () => {
      const res = await fetchWithAuth(
        `/api/warehouses/${encodeURIComponent(warehouseId)}/commodities`,
        {
          method: 'GET',
        }
      );

      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        const err = new Error(
          json?.error?.message || `Failed to load warehouse commodities: HTTP ${res.status}`
        ) as Error & { code?: string; status?: number };
        err.code = json?.error?.code;
        err.status = res.status;
        throw err;
      }

      return {
        warehouseId: json?.data?.warehouseId || warehouseId,
        commodities: json?.data?.commodities || [],
      };
    },
    {
      tags: ['warehouses', 'commodities'],
      staleTimeMs: ENTITY_STALE_MS,
      forceRefresh: options?.forceRefresh,
    }
  );
}

/**
 * Assign one or more active commodities to a warehouse (OWNER/ADMIN only)
 */
export async function assignWarehouseCommodities(
  warehouseId: string,
  commodityIds: string[]
): Promise<{
  warehouseId: string;
  addedCommodityIds: string[];
  skippedExistingIds: string[];
}> {
  const res = await fetchWithAuth(
    `/api/warehouses/${encodeURIComponent(warehouseId)}/commodities`,
    {
      method: 'POST',
      body: JSON.stringify({ commodityIds }),
    }
  );

  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(
      json?.error?.message || `Failed to assign commodities to warehouse: HTTP ${res.status}`
    ) as Error & { code?: string; status?: number };
    err.code = json?.error?.code;
    err.status = res.status;
    throw err;
  }

  invalidateQueryTags('warehouses', 'commodities', 'stock:overview');
  return {
    warehouseId: json?.data?.warehouseId || warehouseId,
    addedCommodityIds: json?.data?.addedCommodityIds || [],
    skippedExistingIds: json?.data?.skippedExistingIds || [],
  };
}

/**
 * Remove a single commodity assignment from a warehouse (OWNER/ADMIN only)
 */
export async function removeWarehouseCommodity(
  warehouseId: string,
  commodityId: string
): Promise<{ warehouseId: string; commodityId: string }> {
  const res = await fetchWithAuth(
    `/api/warehouses/${encodeURIComponent(warehouseId)}/commodities/${encodeURIComponent(
      commodityId
    )}`,
    {
      method: 'DELETE',
    }
  );

  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(
      json?.error?.message || `Failed to remove commodity assignment: HTTP ${res.status}`
    ) as Error & { code?: string; status?: number };
    err.code = json?.error?.code;
    err.status = res.status;
    throw err;
  }

  invalidateQueryTags('warehouses', 'commodities', 'stock:overview');
  return {
    warehouseId: json?.data?.warehouseId || warehouseId,
    commodityId: json?.data?.commodityId || commodityId,
  };
}

/**
 * Create a new commodity in the business catalogue (OWNER/ADMIN only)
 */
export async function createCommodity(name: string): Promise<BusinessCommodity> {
  const res = await fetchWithAuth('/api/commodities', {
    method: 'POST',
    body: JSON.stringify({ name }),
  });

  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(
      json?.error?.message || `Failed to create commodity: HTTP ${res.status}`
    ) as Error & { code?: string; status?: number };
    err.code = json?.error?.code;
    err.status = res.status;
    throw err;
  }

  invalidateQueryTags('commodities', 'warehouses', 'stock:overview');
  return json?.data?.commodity;
}

/**
 * Update a commodity's name or active status (OWNER/ADMIN only)
 */
export async function updateCommodity(
  id: string,
  payload: { name?: string; isActive?: boolean }
): Promise<BusinessCommodity> {
  const res = await fetchWithAuth(`/api/commodities/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });

  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(
      json?.error?.message || `Failed to update commodity: HTTP ${res.status}`
    ) as Error & { code?: string; status?: number };
    err.code = json?.error?.code;
    err.status = res.status;
    throw err;
  }

  invalidateQueryTags('commodities', 'warehouses', 'stock:overview');
  return json?.data?.commodity;
}

export type StockSubmissionStatus =
  | 'PENDING_APPROVAL'
  | 'APPROVED'
  | 'REJECTED'
  | 'WITHDRAWN';

export type StockSubmissionStatusFilter = StockSubmissionStatus | 'ALL';
export type StockPriceUnit = 'KG' | 'QUINTAL' | 'METRIC_TONNE' | 'BAG';
export type StockActualWeightUnit = 'KG' | 'QUINTAL' | 'METRIC_TONNE';

export interface StockTransactionMetadata {
  vehicle_number: string | null;
  sender_name: string | null;
  sender_city: string | null;
  receiver_name: string | null;
  receiver_city: string | null;
}

export interface StockTransactionSubmission extends StockTransactionMetadata {
  id: string;
  business_id: string;
  warehouse_id: string;
  transaction_type: 'INWARD' | 'OUTWARD';
  status: StockSubmissionStatus;
  transaction_date: string;
  reference_number: string | null;
  notes: string | null;
  idempotency_key: string;
  request_payload_hash: string;
  rejection_reason: string | null;
  approved_transaction_id: string | null;
  submitted_by: string;
  submitted_at: string;
  updated_at: string;
  edited_by_owner?: boolean;
  last_edited_by?: string | null;
  last_edited_at?: string | null;
  owner_remark?: string | null;
  verified_at?: string | null;
  items?: StockTransactionSubmissionItem[];
}

export interface StockTransactionSubmissionItem {
  id: string;
  business_id: string;
  submission_id: string;
  warehouse_id: string;
  commodity_id: string;
  line_order: number;
  entered_quantity: number;
  entered_unit: 'KG' | 'QUINTAL' | 'METRIC_TONNE' | 'BAG';
  bag_weight_kg: number | null;
  estimated_weight_kg?: number | null;
  actual_weight?: number | string | null;
  actual_weight_unit?: StockActualWeightUnit | null;
  actual_weight_kg?: number | null;
  effective_weight_kg?: number | null;
  price_per_unit: number | string | null;
  price_unit: StockPriceUnit | null;
  source_unregistered_submission_id: string | null;
  created_at: string;
}

export interface StockTransactionReview {
  id: string;
  business_id: string;
  submission_id: string;
  warehouse_id: string;
  event_type:
    | 'SUBMITTED'
    | 'EDITED'
    | 'OWNER_EDITED'
    | 'WITHDRAWN'
    | 'APPROVED'
    | 'REJECTED'
    | 'RESTORED';
  actor_user_id: string;
  reason: string | null;
  before_snapshot: Record<string, unknown> | null;
  after_snapshot: Record<string, unknown> | null;
  created_at: string;
}

export interface PostedStockTransaction extends StockTransactionMetadata {
  id: string;
  business_id: string;
  warehouse_id: string;
  document_number: string;
  transaction_type: 'OPENING' | 'INWARD' | 'OUTWARD' | 'REVERSAL';
  status: 'POSTED' | 'REVERSED';
  transaction_date: string;
  reference_number: string | null;
  notes: string | null;
  created_by: string;
  created_at: string;
  request_payload_hash: string;
  idempotency_key: string;
  reverses_transaction_id: string | null;
  transfer_id: string | null;
}

export interface StockSubmissionPage {
  submissions: StockTransactionSubmission[];
  pagination: { limit: number; offset: number; total: number };
}

export interface StockSubmissionDetail {
  submission: StockTransactionSubmission;
  items: StockTransactionSubmissionItem[];
}

export interface StockSubmissionReviewHistory {
  submissionId: string;
  reviews: StockTransactionReview[];
}

export interface StockSubmissionReviewResult {
  idempotentReplay?: boolean;
  submission: StockTransactionSubmission;
  transaction?: PostedStockTransaction;
  items: StockTransactionSubmissionItem[];
}

export interface StockSubmissionListFilters {
  status?: StockSubmissionStatusFilter;
  warehouseId?: string;
  transactionType?: 'INWARD' | 'OUTWARD';
  limit?: number;
  offset?: number;
}

export interface StockSubmissionItemInput {
  commodityId: string;
  enteredQuantity: string;
  enteredUnit: StockTransactionSubmissionItem['entered_unit'];
  bagWeightKg?: string | null;
  actualWeight?: string | null;
  actualWeightUnit?: StockActualWeightUnit | null;
  pricePerUnit?: string | null;
  priceUnit?: StockPriceUnit | null;
  sourceUnregisteredSubmissionId?: string | null;
}

export interface StockSubmissionMutationResult {
  idempotentReplay?: boolean;
  submission: StockTransactionSubmission;
  items: StockTransactionSubmissionItem[];
}

export interface SubmitStockTransactionPayload {
  businessId: string;
  warehouseId: string;
  transactionType: 'INWARD' | 'OUTWARD';
  transactionDate: string;
  idempotencyKey: string;
  referenceNumber?: string | null;
  notes?: string | null;
  vehicleNumber?: string | null;
  senderName?: string | null;
  senderCity?: string | null;
  receiverName?: string | null;
  receiverCity?: string | null;
  items: StockSubmissionItemInput[];
}

export interface EditStockTransactionPayload {
  expectedUpdatedAt: string;
  transactionDate: string;
  referenceNumber?: string | null;
  notes?: string | null;
  vehicleNumber?: string | null;
  senderName?: string | null;
  senderCity?: string | null;
  receiverName?: string | null;
  receiverCity?: string | null;
  items: StockSubmissionItemInput[];
}

export interface DirectStockTransactionPayload {
  warehouseId: string;
  transactionType: 'INWARD' | 'OUTWARD';
  transactionDate: string;
  idempotencyKey: string;
  referenceNumber?: string | null;
  notes?: string | null;
  vehicleNumber?: string | null;
  senderName?: string | null;
  senderCity?: string | null;
  receiverName?: string | null;
  receiverCity?: string | null;
  items: StockSubmissionItemInput[];
}

export interface DirectStockTransactionResult {
  idempotentReplay: boolean;
  transaction: PostedStockTransaction;
  entries: Array<Record<string, unknown>>;
}

async function readStockSubmissionResponse<T>(res: Response, fallbackMessage: string): Promise<T> {
  const json = await res.json().catch(() => null) as {
    data?: T;
    error?: { message?: string; code?: string };
  } | null;
  if (!res.ok) {
    const error = new Error(json?.error?.message || `${fallbackMessage}: HTTP ${res.status}`) as Error & {
      code?: string;
      status?: number;
    };
    error.code = json?.error?.code;
    error.status = res.status;
    throw error;
  }
  if (!json || !('data' in json)) {
    throw new Error(`${fallbackMessage}: Invalid server response (HTTP ${res.status})`);
  }
  return json.data as T;
}

function stockSubmissionQuery(filters: StockSubmissionListFilters = {}): string {
  const params = new URLSearchParams();
  if (filters.status) params.set('status', filters.status);
  if (filters.warehouseId) params.set('warehouseId', filters.warehouseId);
  if (filters.transactionType) params.set('transactionType', filters.transactionType);
  if (filters.limit !== undefined) params.set('limit', String(filters.limit));
  if (filters.offset !== undefined) params.set('offset', String(filters.offset));
  const query = params.toString();
  return query ? `?${query}` : '';
}

export function peekCachedStockSubmissions(
  filters: StockSubmissionListFilters = {}
): StockSubmissionPage | undefined {
  return peekQueryCache<StockSubmissionPage>(`stock:submissions:all:${stockSubmissionQuery(filters)}`);
}

/** List the active business's submissions (OWNER/ADMIN only). */
export async function getStockSubmissions(
  filters: StockSubmissionListFilters = {},
  options?: { forceRefresh?: boolean }
): Promise<StockSubmissionPage> {
  const query = stockSubmissionQuery(filters);
  return fetchWithSwrCache(
    `stock:submissions:all:${query}`,
    async () => {
      const res = await fetchWithAuth(`/api/stock-submissions${query}`, {
        method: 'GET',
      });
      return readStockSubmissionResponse<StockSubmissionPage>(
        res,
        'Failed to load stock submissions'
      );
    },
    {
      tags: ['stock:submissions'],
      staleTimeMs: SUBMISSIONS_STALE_MS,
      forceRefresh: options?.forceRefresh,
    }
  );
}

export function peekCachedMyStockSubmissions(
  filters: StockSubmissionListFilters = {}
): StockSubmissionPage | undefined {
  return peekQueryCache<StockSubmissionPage>(`stock:submissions:mine:${stockSubmissionQuery(filters)}`);
}

/** List only the authenticated employee's own submissions. */
export async function getMyStockSubmissions(
  filters: StockSubmissionListFilters = {},
  options?: { forceRefresh?: boolean }
): Promise<StockSubmissionPage> {
  const query = stockSubmissionQuery(filters);
  return fetchWithSwrCache(
    `stock:submissions:mine:${query}`,
    async () => {
      const res = await fetchWithAuth(`/api/stock-submissions/mine${query}`, {
        method: 'GET',
      });
      return readStockSubmissionResponse<StockSubmissionPage>(
        res,
        'Failed to load your stock submissions'
      );
    },
    {
      tags: ['stock:submissions'],
      staleTimeMs: SUBMISSIONS_STALE_MS,
      forceRefresh: options?.forceRefresh,
    }
  );
}

/** Fetch a submission header and its ordered item rows. */
export async function getStockSubmission(id: string): Promise<StockSubmissionDetail> {
  return fetchWithSwrCache(
    `stock:submission:${id}`,
    async () => {
      const res = await fetchWithAuth(`/api/stock-submissions/${encodeURIComponent(id)}`, {
        method: 'GET',
      });
      return readStockSubmissionResponse<StockSubmissionDetail>(
        res,
        'Failed to load stock submission'
      );
    },
    {
      tags: ['stock:submissions'],
      staleTimeMs: SUBMISSIONS_STALE_MS,
    }
  );
}

/** Fetch append-only review history for a visible submission. */
export async function getStockSubmissionReviews(id: string): Promise<StockSubmissionReviewHistory> {
  return fetchWithSwrCache(
    `stock:submission-reviews:${id}`,
    async () => {
      const res = await fetchWithAuth(`/api/stock-submissions/${encodeURIComponent(id)}/reviews`, {
        method: 'GET',
      });
      return readStockSubmissionResponse<StockSubmissionReviewHistory>(
        res,
        'Failed to load stock review history'
      );
    },
    {
      tags: ['stock:submissions'],
      staleTimeMs: SUBMISSIONS_STALE_MS,
    }
  );
}

/** Approve a pending stock submission (OWNER/ADMIN only). */
export async function approveStockSubmission(
  id: string,
  priceOverrides: Array<{
    submissionItemId: string;
    pricePerUnit: string | null;
    priceUnit: StockPriceUnit | null;
    actualWeight?: string | null;
    actualWeightUnit?: StockActualWeightUnit | null;
  }>,
  remark?: string | null
): Promise<StockSubmissionReviewResult> {
  const res = await fetchWithAuth(`/api/stock-submissions/${encodeURIComponent(id)}/approve`, {
    method: 'POST',
    body: JSON.stringify({
      priceOverrides,
      remark: remark ?? null,
    }),
  });
  const data = await readStockSubmissionResponse<StockSubmissionReviewResult>(
    res,
    'Failed to approve stock submission'
  );
  invalidateQueryTags(
    'stock:submissions',
    'stock:history',
    'stock:overview',
    'warehouses',
    'stock:reports'
  );
  return data;
}

export interface OwnerEditStockSubmissionPayload {
  expectedUpdatedAt: string;
  warehouseId: string;
  transactionType: 'INWARD' | 'OUTWARD';
  referenceNumber?: string | null;
  notes?: string | null;
  remark?: string | null;
  vehicleNumber?: string | null;
  senderName?: string | null;
  senderCity?: string | null;
  receiverName?: string | null;
  receiverCity?: string | null;
  items: StockSubmissionItemInput[];
}

/** Edit an employee stock submission as OWNER/ADMIN (auto-verifies if pending; allowed before 12 AM IST of verification day). */
export async function ownerEditStockSubmission(
  id: string,
  payload: OwnerEditStockSubmissionPayload
): Promise<StockSubmissionReviewResult> {
  const res = await fetchWithAuth(`/api/stock-submissions/${encodeURIComponent(id)}/owner-edit`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
  const data = await readStockSubmissionResponse<StockSubmissionReviewResult>(
    res,
    'Failed to save owner edits to stock submission'
  );
  invalidateQueryTags(
    'stock:submissions',
    'stock:history',
    'stock:overview',
    'warehouses',
    'stock:reports'
  );
  return data;
}

/** Reject a pending stock submission with a required reason (OWNER/ADMIN only). */
export async function rejectStockSubmission(
  id: string,
  reason: string
): Promise<StockSubmissionReviewResult> {
  const res = await fetchWithAuth(`/api/stock-submissions/${encodeURIComponent(id)}/reject`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  });
  const data = await readStockSubmissionResponse<StockSubmissionReviewResult>(
    res,
    'Failed to reject stock submission'
  );
  invalidateQueryTags('stock:submissions', 'stock:history');
  return data;
}

/** Restore a rejected stock submission to pending approval (OWNER/ADMIN only). */
export async function restoreStockSubmission(id: string): Promise<StockSubmissionReviewResult> {
  const res = await fetchWithAuth(`/api/stock-submissions/${encodeURIComponent(id)}/restore`, {
    method: 'POST',
  });
  const data = await readStockSubmissionResponse<StockSubmissionReviewResult>(
    res,
    'Failed to restore stock submission'
  );
  invalidateQueryTags('stock:submissions', 'stock:history');
  return data;
}

/** Post stock immediately as an authenticated OWNER/ADMIN. */
export async function postDirectStockTransaction(
  payload: DirectStockTransactionPayload
): Promise<DirectStockTransactionResult> {
  const res = await fetchWithAuth('/api/stock/transactions', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  const data = await readStockSubmissionResponse<DirectStockTransactionResult>(
    res,
    'Failed to post stock transaction'
  );
  invalidateQueryTags(
    'stock:history',
    'stock:overview',
    'warehouses',
    'stock:reports'
  );
  return data;
}

async function callEmployeeSubmissionRpc<T>(
  rpcName: string,
  args: Record<string, unknown>,
  fallbackMessage: string
): Promise<T> {
  const { data, error } = await supabase.rpc(rpcName, args);
  if (error) {
    const err = new Error(error.message || fallbackMessage) as Error & { code?: string };
    err.code = error.code;
    throw err;
  }
  invalidateQueryTags('stock:submissions', 'stock:history', 'stock:overview');
  return data as T;
}

/** Submit employee stock for approval through the authenticated Supabase session. */
export async function submitStockTransactionSubmission(
  payload: SubmitStockTransactionPayload
): Promise<StockSubmissionMutationResult> {
  return callEmployeeSubmissionRpc(
    'submit_stock_transaction',
    {
      p_business_id: payload.businessId,
      p_warehouse_id: payload.warehouseId,
      p_transaction_type: payload.transactionType,
      p_transaction_date: payload.transactionDate,
      p_idempotency_key: payload.idempotencyKey,
      p_items: payload.items.map((item) => ({
        commodity_id: item.commodityId,
        entered_quantity: item.enteredQuantity,
        entered_unit: item.enteredUnit,
        bag_weight_kg: item.enteredUnit === 'BAG' ? item.bagWeightKg : null,
        actual_weight: item.actualWeight || null,
        actual_weight_unit: item.actualWeight ? item.actualWeightUnit || null : null,
        price_per_unit: item.pricePerUnit || null,
        price_unit: item.priceUnit || null,
        source_unregistered_submission_id: item.sourceUnregisteredSubmissionId || null,
      })),
      p_request_payload_hash: null,
      p_reference_number: payload.referenceNumber || null,
      p_notes: payload.notes || null,
      p_vehicle_number: payload.vehicleNumber || null,
      p_sender_name: payload.senderName || null,
      p_sender_city: payload.senderCity || null,
      p_receiver_name: payload.receiverName || null,
      p_receiver_city: payload.receiverCity || null,
    },
    'Failed to submit stock transaction'
  );
}

/** Replace an employee's pending stock submission through its authenticated RPC. */
export async function editStockTransactionSubmission(
  submissionId: string,
  payload: EditStockTransactionPayload
): Promise<StockSubmissionMutationResult> {
  return callEmployeeSubmissionRpc(
    'edit_stock_transaction_submission',
    {
      p_submission_id: submissionId,
      p_expected_updated_at: payload.expectedUpdatedAt,
      p_transaction_date: payload.transactionDate,
      p_items: payload.items.map((item) => ({
        commodity_id: item.commodityId,
        entered_quantity: item.enteredQuantity,
        entered_unit: item.enteredUnit,
        bag_weight_kg: item.enteredUnit === 'BAG' ? item.bagWeightKg : null,
        actual_weight: item.actualWeight || null,
        actual_weight_unit: item.actualWeight ? item.actualWeightUnit || null : null,
        price_per_unit: item.pricePerUnit || null,
        price_unit: item.priceUnit || null,
        source_unregistered_submission_id: item.sourceUnregisteredSubmissionId || null,
      })),
      p_request_payload_hash: null,
      p_reference_number: payload.referenceNumber || null,
      p_notes: payload.notes || null,
      p_vehicle_number: payload.vehicleNumber || null,
      p_sender_name: payload.senderName || null,
      p_sender_city: payload.senderCity || null,
      p_receiver_name: payload.receiverName || null,
      p_receiver_city: payload.receiverCity || null,
    },
    'Failed to edit stock submission'
  );
}

/** Withdraw an employee's pending stock submission through its authenticated RPC. */
export async function withdrawStockTransactionSubmission(
  submissionId: string
): Promise<StockSubmissionMutationResult> {
  return callEmployeeSubmissionRpc(
    'withdraw_stock_transaction_submission',
    { p_submission_id: submissionId },
    'Failed to withdraw stock submission'
  );
}

export interface WarehouseStockCommodityBalance {
  commodityId: string;
  name: string;
  isActive: boolean;
  availableQuantityKg: number;
  updatedAt: string | null;
}

export interface CommodityStockWarehouseBreakdown {
  warehouseId: string;
  warehouseName: string;
  warehouseCode: string;
  availableQuantityKg: number;
}

export interface CommodityStockSummary {
  commodityId: string;
  name: string;
  isActive: boolean;
  totalQuantityKg: number;
  warehouseCount: number;
  warehouses: CommodityStockWarehouseBreakdown[];
}

export interface WarehouseStockSummary {
  id: string;
  warehouseCode: string;
  name: string;
  address: string | null;
  city: string | null;
  state: string | null;
  storageFocus: string | null;
  status: string;
  totalStockKg: number;
  totalCapacityKg: number | null;
  emptyCapacityKg: number | null;
  occupiedPercentage: number | null;
  inwardTotalKg: number;
  outwardTotalKg: number;
  commodityCount: number;
  commodities: WarehouseStockCommodityBalance[];
}

export interface StockOverviewResponse {
  totals: {
    totalStockKg: number;
    warehouseCount: number;
    commodityCount: number;
    commoditiesWithStockCount: number;
    totalInwardKg: number;
    totalOutwardKg: number;
    totalCapacityKg: number | null;
    totalEmptyCapacityKg: number | null;
    warehousesWithCapacityCount: number;
  };
  commoditySummary: CommodityStockSummary[];
  warehouseSummary: WarehouseStockSummary[];
}

export interface StockLedgerEntrySummary {
  id: string;
  commodityId: string;
  commodityName: string;
  entryType: string;
  enteredQuantity: number;
  enteredUnit: string;
  bagWeightKg: number | null;
  estimatedWeightKg?: number;
  actualWeight?: number | null;
  actualWeightUnit?: StockActualWeightUnit | null;
  actualWeightKg?: number | null;
  effectiveWeightKg?: number;
  pricePerUnit: number | null;
  priceUnit: StockPriceUnit | null;
  quantityKg: number;
  signedQuantityKg: number;
}

export interface StockLedgerTransactionSummary {
  id: string;
  documentNumber: string;
  transactionType: 'OPENING' | 'INWARD' | 'OUTWARD' | 'REVERSAL';
  status: 'POSTED' | 'REVERSED';
  transactionDate: string;
  referenceNumber: string | null;
  notes: string | null;
  vehicleNumber: string | null;
  senderName: string | null;
  senderCity: string | null;
  receiverName: string | null;
  receiverCity: string | null;
  createdAt: string;
  entries: StockLedgerEntrySummary[];
}

export interface OwnerStockTransaction extends StockLedgerTransactionSummary {
  warehouseId: string;
  warehouseName: string;
}

export interface OwnerStockTransactionPage {
  transactions: OwnerStockTransaction[];
  pagination: { limit: number; offset: number; total: number };
}

export interface WarehouseStockDetailResponse {
  warehouse: {
    id: string;
    warehouseCode: string;
    name: string;
    address: string | null;
    city: string | null;
    state: string | null;
    storageFocus: string | null;
    totalCapacityKg: number | null;
    status: string;
  };
  totals: {
    totalStockKg: number;
    totalCapacityKg: number | null;
    emptyCapacityKg: number | null;
    occupiedPercentage: number | null;
    commodityCount: number;
    inwardTotalKg: number;
    outwardTotalKg: number;
  };
  commodities: WarehouseStockCommodityBalance[];
  recentTransactions: StockLedgerTransactionSummary[];
}

export interface WarehouseHistoryFilters {
  commodityId?: string;
  employeeId?: string;
  fromDate?: string;
  toDate?: string;
  supplier?: string;
  customer?: string;
  direction?: 'INWARD' | 'OUTWARD';
}

export interface WarehouseHistoryEntry {
  id: string;
  commodityId: string;
  commodityName: string;
  entryType: 'OPENING' | 'INWARD' | 'OUTWARD' | 'REVERSAL';
  direction: 1 | -1;
  enteredQuantity: number;
  enteredUnit: 'KG' | 'QUINTAL' | 'METRIC_TONNE' | 'BAG';
  bagWeightKg: number | null;
  estimatedWeightKg?: number;
  actualWeight?: number | null;
  actualWeightUnit?: StockActualWeightUnit | null;
  actualWeightKg?: number | null;
  effectiveWeightKg?: number;
  quantityKg: number;
}

export interface WarehouseHistoryTransaction {
  id: string;
  documentNumber: string;
  transactionType: 'OPENING' | 'INWARD' | 'OUTWARD' | 'REVERSAL';
  status: 'POSTED' | 'REVERSED';
  transactionDate: string;
  referenceNumber: string | null;
  vehicleNumber: string | null;
  supplierName: string | null;
  customerName: string | null;
  createdAt: string;
  actorUserId: string;
  actorRole: 'EMPLOYEE' | 'OWNER_ADMIN';
  actorName: string;
  reversalOfDocumentNumber: string | null;
  entries: WarehouseHistoryEntry[];
}

export interface WarehouseHistoryPage {
  transactions: WarehouseHistoryTransaction[];
  pagination: { limit: number; offset: number; total: number };
}

export interface WarehouseHistoryActor {
  actorUserId: string;
  actorRole: 'EMPLOYEE' | 'OWNER_ADMIN';
  actorName: string;
}

/** Fetch recent posted stock transactions across the active business (OWNER/ADMIN only). */
export async function getOwnerStockTransactions(
  limit = 20,
  offset = 0
): Promise<OwnerStockTransactionPage> {
  const params = new URLSearchParams({ limit: String(limit), offset: String(offset) });
  return fetchWithSwrCache(
    `stock:transactions:${params.toString()}`,
    async () => {
      const res = await fetchWithAuth(`/api/stock/transactions?${params.toString()}`, {
        method: 'GET',
      });
      return readStockSubmissionResponse<OwnerStockTransactionPage>(
        res,
        'Failed to load stock transactions'
      );
    },
    {
      tags: ['stock:history'],
      staleTimeMs: STOCK_STALE_MS,
    }
  );
}

export function peekCachedStockOverview(
  options: { includeInactive?: boolean } = {}
): StockOverviewResponse | undefined {
  return peekQueryCache<StockOverviewResponse>(
    `stock:overview:${options.includeInactive ? '1' : '0'}`
  );
}

/** Fetch aggregated stock overview across accessible warehouses. */
export async function getStockOverview(
  options: { includeInactive?: boolean; forceRefresh?: boolean } = {}
): Promise<StockOverviewResponse> {
  const query = options.includeInactive ? '?includeInactive=true' : '';
  return fetchWithSwrCache(
    `stock:overview:${options.includeInactive ? '1' : '0'}`,
    async () => {
      const res = await fetchWithAuth(`/api/stock/overview${query}`, {
        method: 'GET',
      });
      return readStockSubmissionResponse<StockOverviewResponse>(
        res,
        'Failed to load stock overview'
      );
    },
    {
      tags: ['stock:overview'],
      staleTimeMs: STOCK_STALE_MS,
      forceRefresh: options.forceRefresh,
    }
  );
}

export function peekCachedWarehouseStockDetail(
  warehouseId: string
): WarehouseStockDetailResponse | undefined {
  return peekQueryCache<WarehouseStockDetailResponse>(`stock:warehouse-detail:${warehouseId}`);
}

/** Fetch live commodity balances and recent movements for a single warehouse. */
export async function getWarehouseStockDetail(
  warehouseId: string,
  options?: { forceRefresh?: boolean }
): Promise<WarehouseStockDetailResponse> {
  return fetchWithSwrCache(
    `stock:warehouse-detail:${warehouseId}`,
    async () => {
      const res = await fetchWithAuth(
        `/api/stock/warehouses/${encodeURIComponent(warehouseId)}`,
        {
          method: 'GET',
        }
      );
      return readStockSubmissionResponse<WarehouseStockDetailResponse>(
        res,
        'Failed to load warehouse stock details'
      );
    },
    {
      tags: ['stock:overview', 'warehouses'],
      staleTimeMs: STOCK_STALE_MS,
      forceRefresh: options?.forceRefresh,
    }
  );
}

/** Fetch a transaction-paginated warehouse history page using combined server-side filters. */
export async function getWarehouseStockHistory(
  warehouseId: string,
  filters: WarehouseHistoryFilters = {},
  offset = 0
): Promise<WarehouseHistoryPage> {
  const params = new URLSearchParams({ offset: String(offset) });
  for (const [key, value] of Object.entries(filters)) {
    if (value) params.set(key, value);
  }
  const qs = params.toString();
  return fetchWithSwrCache(
    `stock:wh-history:${warehouseId}:${qs}`,
    async () => {
      const res = await fetchWithAuth(
        `/api/stock/warehouses/${encodeURIComponent(warehouseId)}/history?${qs}`,
        { method: 'GET' }
      );
      return readStockSubmissionResponse<WarehouseHistoryPage>(
        res,
        'Failed to load warehouse transaction history'
      );
    },
    {
      tags: ['stock:history'],
      staleTimeMs: STOCK_STALE_MS,
    }
  );
}

/** Fetch historical transaction actors for the warehouse employee/creator filter. */
export async function getWarehouseHistoryActors(
  warehouseId: string
): Promise<WarehouseHistoryActor[]> {
  return fetchWithSwrCache(
    `stock:wh-actors:${warehouseId}`,
    async () => {
      const res = await fetchWithAuth(
        `/api/stock/warehouses/${encodeURIComponent(warehouseId)}/history/employees`,
        { method: 'GET' }
      );
      const data = await readStockSubmissionResponse<{ employees: WarehouseHistoryActor[] }>(
        res,
        'Failed to load warehouse history employees'
      );
      return data.employees;
    },
    {
      tags: ['warehouses', 'employees'],
      staleTimeMs: ENTITY_STALE_MS,
    }
  );
}

/** Export every transaction matching the same server-side filters, independent of UI pagination. */
export async function exportWarehouseStockHistory(
  warehouseId: string,
  filters: WarehouseHistoryFilters,
  format: 'xlsx' | 'pdf'
): Promise<Blob> {
  const params = new URLSearchParams({ format });
  for (const [key, value] of Object.entries(filters)) {
    if (value) params.set(key, value);
  }
  const res = await fetchWithAuth(
    `/api/stock/warehouses/${encodeURIComponent(warehouseId)}/history/export?${params.toString()}`,
    { method: 'GET' }
  );
  if (!res.ok) {
    const json = await res.json().catch(() => ({}));
    throw new Error(json?.error?.message || `Failed to export transaction history: HTTP ${res.status}`);
  }
  return res.blob();
}

export type UnifiedStockHistoryStatus =
  | 'POSTED'
  | 'APPROVED'
  | 'PENDING_APPROVAL'
  | 'REJECTED'
  | 'WITHDRAWN'
  | 'REVERSED';

export type UnifiedStockHistoryType = 'OPENING' | 'INWARD' | 'OUTWARD' | 'REVERSAL';
export type UnifiedStockActorRole = 'EMPLOYEE' | 'OWNER_ADMIN';

export type StockHistoryExportScope =
  | 'STOCK_HISTORY'
  | 'WAREHOUSE_DETAILS'
  | 'COMMODITY_DETAILS'
  | 'EMPLOYEE_DETAILS';

export interface UnifiedStockHistoryFilters {
  warehouseId?: string;
  warehouseSearch?: string;
  commodityId?: string;
  commoditySearch?: string;
  actorUserId?: string;
  actorSearch?: string;
  actorRole?: UnifiedStockActorRole;
  transactionType?: UnifiedStockHistoryType;
  status?: UnifiedStockHistoryStatus;
  fromDate?: string;
  toDate?: string;
  supplier?: string;
  customer?: string;
  exportScope?: StockHistoryExportScope;
}

export interface UnifiedStockHistoryItem {
  id: string;
  commodityId: string;
  commodityName: string;
  entryType: 'OPENING' | 'INWARD' | 'OUTWARD' | 'REVERSAL';
  enteredQuantity: number;
  enteredUnit: 'KG' | 'QUINTAL' | 'METRIC_TONNE' | 'BAG';
  bagWeightKg: number | null;
  estimatedWeightKg?: number;
  actualWeight?: number | null;
  actualWeightUnit?: StockActualWeightUnit | null;
  actualWeightKg?: number | null;
  effectiveWeightKg?: number;
  quantityKg: number;
  pricePerUnit: number | null;
  priceUnit: StockPriceUnit | null;
}

export interface UnifiedStockHistoryEntry {
  id: string;
  entrySource: 'SUBMISSION' | 'DIRECT';
  submissionId: string | null;
  transactionId: string | null;
  documentNumber: string | null;
  reversalOfDocumentNumber: string | null;
  warehouseId: string;
  warehouseName: string;
  warehouseCode: string;
  transactionType: UnifiedStockHistoryType;
  status: UnifiedStockHistoryStatus;
  transactionDate: string;
  createdAt: string;
  actorUserId: string;
  actorRole: UnifiedStockActorRole;
  actorName: string;
  referenceNumber: string | null;
  vehicleNumber: string | null;
  senderName: string | null;
  senderCity: string | null;
  receiverName: string | null;
  receiverCity: string | null;
  supplierName: string | null;
  customerName: string | null;
  notes: string | null;
  rejectionReason: string | null;
  updatedAt?: string | null;
  editedByOwner?: boolean;
  lastEditedBy?: string | null;
  lastEditedByName?: string | null;
  lastEditedAt?: string | null;
  ownerRemark?: string | null;
  verifiedAt?: string | null;
  items: UnifiedStockHistoryItem[];
}

export interface UnifiedStockHistoryActor {
  actorUserId: string;
  actorRole: UnifiedStockActorRole;
  actorName: string;
}

export interface UnifiedStockHistoryPage {
  entries: UnifiedStockHistoryEntry[];
  actors: UnifiedStockHistoryActor[];
  pagination: { limit: number; offset: number; total: number };
}

function buildUnifiedHistoryQueryString(
  filters: UnifiedStockHistoryFilters = {},
  limit = 10,
  offset = 0
): string {
  const params = new URLSearchParams({ limit: String(limit), offset: String(offset) });
  const sortedEntries = Object.entries(filters).sort(([a], [b]) => a.localeCompare(b));
  for (const [key, value] of sortedEntries) {
    if (value) params.set(key, value);
  }
  return params.toString();
}

export function peekCachedUnifiedStockHistory(
  filters: UnifiedStockHistoryFilters = {},
  limit = 10,
  offset = 0
): UnifiedStockHistoryPage | undefined {
  return peekQueryCache<UnifiedStockHistoryPage>(
    `stock:unified-history:${buildUnifiedHistoryQueryString(filters, limit, offset)}`
  );
}

/** Fetch unified business-wide stock entry history (direct owner/admin entries + employee submissions). */
export async function getUnifiedStockHistory(
  filters: UnifiedStockHistoryFilters = {},
  limit = 10,
  offset = 0,
  options?: { forceRefresh?: boolean }
): Promise<UnifiedStockHistoryPage> {
  const qs = buildUnifiedHistoryQueryString(filters, limit, offset);
  return fetchWithSwrCache(
    `stock:unified-history:${qs}`,
    async () => {
      const res = await fetchWithAuth(`/api/stock/history?${qs}`, {
        method: 'GET',
      });
      return readStockSubmissionResponse<UnifiedStockHistoryPage>(
        res,
        'Failed to load stock history'
      );
    },
    {
      tags: ['stock:history'],
      staleTimeMs: STOCK_STALE_MS,
      forceRefresh: options?.forceRefresh,
    }
  );
}

/** Export all matching business-wide stock history entries to Excel (.xlsx) or PDF (.pdf). */
export async function exportUnifiedStockHistory(
  filters: UnifiedStockHistoryFilters,
  format: 'xlsx' | 'pdf'
): Promise<Blob> {
  const params = new URLSearchParams({ format });
  for (const [key, value] of Object.entries(filters)) {
    if (value) params.set(key, value);
  }
  const res = await fetchWithAuth(`/api/stock/history/export?${params.toString()}`, {
    method: 'GET',
  });
  if (!res.ok) {
    const json = await res.json().catch(() => ({}));
    throw new Error(json?.error?.message || `Failed to export stock history: HTTP ${res.status}`);
  }
  return res.blob();
}

// ============================================================================
// Stock Reports API Helpers (Scheduled Daily / Weekly / Monthly / Yearly IST)
// ============================================================================

export type ReportFrequency = 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';
export type ReportTriggerSource = 'SCHEDULED' | 'CATCHUP' | 'MANUAL';
export type MovementSourceType = 'APPROVED_MOVEMENT' | 'OWNER_DIRECT_ENTRY' | 'REVERSAL';

export interface ReportScheduleInfo {
  reportType: ReportFrequency;
  cronLabel: string;
  nextRunUtc: string;
  nextRunIstLabel: string;
}

export interface StockReportSummary {
  approvedMovementCount: number;
  directEntryCount: number;
  reversalCount: number;
  totalTransactionCount: number;
  totalInwardKg: number;
  totalOutwardKg: number;
  netChangeKg: number;
  openingTotalStockKg: number;
  closingTotalStockKg: number;
  activeWarehouseCount: number;
  commodityBalanceCount: number;
}

export interface StockReportListItem {
  id: string;
  slug: string;
  businessId: string;
  businessName: string;
  reportType: ReportFrequency;
  periodKey: string;
  periodLabel: string;
  periodStartDate: string;
  periodEndDate: string;
  scheduledForUtc: string;
  scheduledForIst: string;
  generatedAtUtc: string;
  generatedAtIst: string;
  triggerSource: ReportTriggerSource;
  isLiveSnapshot: boolean;
  summary: StockReportSummary;
}

export interface StockReportMovementItem {
  id: string;
  commodityId: string;
  commodityName: string;
  entryType: 'OPENING' | 'INWARD' | 'OUTWARD' | 'REVERSAL';
  direction: 1 | -1;
  enteredQuantity: number;
  enteredUnit: 'KG' | 'QUINTAL' | 'METRIC_TONNE' | 'BAG';
  bagWeightKg: number | null;
  estimatedWeightKg?: number;
  actualWeight?: number | null;
  actualWeightUnit?: StockActualWeightUnit | null;
  actualWeightKg?: number | null;
  effectiveWeightKg?: number;
  quantityKg: number;
  signedQuantityKg: number;
  pricePerUnit: number | null;
  priceUnit: StockPriceUnit | null;
  lineTotalPrice: number | null;
}

export interface StockReportMovement {
  transactionId: string;
  documentNumber: string;
  source: MovementSourceType;
  submissionId: string | null;
  submittedAtUtc: string | null;
  submittedAtIst: string | null;
  reversalOfDocumentNumber: string | null;
  transactionType: 'OPENING' | 'INWARD' | 'OUTWARD' | 'REVERSAL';
  status: 'POSTED' | 'REVERSED';
  transactionDate: string;
  postedAtUtc: string;
  postedAtIst: string;
  warehouseId: string;
  warehouseName: string;
  warehouseCode: string;
  actorUserId: string;
  actorRole: 'EMPLOYEE' | 'OWNER_ADMIN';
  actorName: string;
  actorEmployeeCode: string | null;
  supplierName: string | null;
  supplierCity: string | null;
  customerName: string | null;
  customerCity: string | null;
  partyName: string | null;
  partyCity: string | null;
  vehicleNumber: string | null;
  referenceNumber: string | null;
  notes: string | null;
  netQuantityKg: number;
  totalPrice: number | null;
  items: StockReportMovementItem[];
}

export interface StockReportBalanceRow {
  warehouseId: string;
  warehouseName: string;
  warehouseCode: string;
  commodityId: string;
  commodityName: string;
  openingStockKg: number;
  periodInwardKg: number;
  periodOutwardKg: number;
  netChangeKg: number;
  closingStockKg: number;
  lastActorName: string | null;
  lastActorRole: 'EMPLOYEE' | 'OWNER_ADMIN' | null;
  lastActorEmployeeCode: string | null;
  lastDocumentNumber: string | null;
  lastMovedAtIst: string | null;
}

export interface StockReportActorSummary {
  actorUserId: string;
  actorName: string;
  actorRole: 'EMPLOYEE' | 'OWNER_ADMIN';
  employeeCode: string | null;
  approvedMovementCount: number;
  directEntryCount: number;
  reversalCount: number;
  totalTransactions: number;
  totalInwardKg: number;
  totalOutwardKg: number;
  netChangeKg: number;
}

export interface StockReportDetail extends StockReportListItem {
  movements: StockReportMovement[];
  warehouseBalances: StockReportBalanceRow[];
  actorSummaries?: StockReportActorSummary[];
}

export interface StockReportsPageResponse {
  reports: StockReportListItem[];
  schedules: Record<ReportFrequency, ReportScheduleInfo>;
  pagination: {
    limit: number;
    offset: number;
    total: number;
  };
}

export function peekCachedStockReports(
  type: ReportFrequency,
  limit = 10,
  offset = 0
): StockReportsPageResponse | undefined {
  return peekQueryCache<StockReportsPageResponse>(`stock:reports:${type}:${limit}:${offset}`);
}

export async function getStockReports(
  type: ReportFrequency,
  limit = 10,
  offset = 0,
  options?: { forceRefresh?: boolean }
): Promise<StockReportsPageResponse> {
  const params = new URLSearchParams({
    type,
    limit: String(limit),
    offset: String(offset),
  });
  return fetchWithSwrCache(
    `stock:reports:${type}:${limit}:${offset}`,
    async () => {
      const res = await fetchWithAuth(`/api/stock/reports?${params.toString()}`);
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message || `Failed to load stock reports: HTTP ${res.status}`);
      }
      return json.data as StockReportsPageResponse;
    },
    {
      tags: ['stock:reports'],
      staleTimeMs: REPORTS_STALE_MS,
      forceRefresh: options?.forceRefresh,
    }
  );
}

export function peekCachedStockReportDetail(reportId: string): StockReportDetail | undefined {
  return peekQueryCache<StockReportDetail>(`stock:report-detail:${reportId}`);
}

export async function getStockReportDetail(
  reportId: string,
  options?: { forceRefresh?: boolean }
): Promise<StockReportDetail> {
  return fetchWithSwrCache(
    `stock:report-detail:${reportId}`,
    async () => {
      const res = await fetchWithAuth(`/api/stock/reports/${encodeURIComponent(reportId)}`);
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(
          json?.error?.message || `Failed to load stock report details: HTTP ${res.status}`
        );
      }
      return json.data.report as StockReportDetail;
    },
    {
      tags: ['stock:reports'],
      staleTimeMs: ENTITY_STALE_MS,
      forceRefresh: options?.forceRefresh,
    }
  );
}

export async function generateStockReport(
  type: ReportFrequency,
  mode: 'CURRENT' | 'CATCHUP' = 'CURRENT'
): Promise<StockReportDetail | null> {
  const res = await fetchWithAuth('/api/stock/reports/generate', {
    method: 'POST',
    body: JSON.stringify({ type, mode }),
  });
  const json = await res.json();
  if (!res.ok || !json.success) {
    throw new Error(json?.error?.message || `Failed to generate stock report: HTTP ${res.status}`);
  }
  invalidateQueryTags('stock:reports');
  return (json.data.report as StockReportDetail | null) || null;
}

export async function exportStockReport(
  reportId: string,
  format: 'xlsx' | 'pdf'
): Promise<Blob> {
  const params = new URLSearchParams({ format });
  const res = await fetchWithAuth(
    `/api/stock/reports/${encodeURIComponent(reportId)}/export?${params.toString()}`,
    { method: 'GET' }
  );
  if (!res.ok) {
    const json = await res.json().catch(() => ({}));
    throw new Error(json?.error?.message || `Failed to export stock report: HTTP ${res.status}`);
  }
  return res.blob();
}



