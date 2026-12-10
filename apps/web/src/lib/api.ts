import { supabase } from './supabase';

export type BusinessType = 'DAL_MILL' | 'TRADING' | 'BOTH';
export type BusinessLanguage = 'en' | 'hi' | 'mr';

export interface BusinessData {
  id: string;
  name: string;
  businessType: BusinessType;
  defaultLanguage: BusinessLanguage;
  role: string;
  employeeCode?: string | null;
}

export interface BusinessStatusResponse {
  hasBusiness: boolean;
  business: BusinessData | null;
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
  status: string;
  createdAt: string;
  updatedAt: string;
  assignedEmployees?: AssignedEmployeeSummary[];
}

export interface WarehousePayload {
  name: string;
  address?: string;
  city?: string;
  state?: string;
  storageFocus?: string;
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

const API_BASE_URL = import.meta.env.VITE_API_URL || '';

/**
 * Helper to make authenticated requests to the DhaanyaOS Express API
 */
export async function fetchWithAuth(endpoint: string, options: RequestInit = {}): Promise<Response> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;

  const headers = new Headers(options.headers || {});
  headers.set('Content-Type', 'application/json');
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const url = endpoint.startsWith('http') ? endpoint : `${API_BASE_URL}${endpoint}`;
  return fetch(url, {
    ...options,
    headers,
  });
}

/**
 * Fetch the authenticated user's current business profile
 */
export async function getCurrentBusiness(): Promise<BusinessStatusResponse> {
  const res = await fetchWithAuth('/api/businesses/current', {
    method: 'GET',
  });

  if (!res.ok) {
    const errorJson = await res.json().catch(() => ({}));
    throw new Error(errorJson?.error?.message || `Failed to fetch business status: HTTP ${res.status}`);
  }

  const json = await res.json();
  return json.data;
}

/**
 * Create a new business with the authenticated user as owner
 */
export async function createBusiness(payload: {
  name: string;
  businessType: BusinessType;
  defaultLanguage: BusinessLanguage;
}): Promise<{ businessId: string }> {
  const res = await fetchWithAuth('/api/businesses', {
    method: 'POST',
    body: JSON.stringify(payload),
  });

  const json = await res.json().catch(() => ({}));

  if (!res.ok) {
    throw new Error(json?.error?.message || `Failed to create business: HTTP ${res.status}`);
  }

  const businessId = json?.data?.businessId || json?.businessId;
  return { businessId };
}

/**
 * Fetch all warehouses for the authenticated user's active business
 */
export async function getWarehouses(): Promise<{ warehouses: Warehouse[]; role?: string }> {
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
}

/**
 * Fetch a single warehouse by ID (for employees, backend enforces active warehouse assignment)
 */
export async function getWarehouseById(
  warehouseId: string
): Promise<{ warehouse: Warehouse; role?: string }> {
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

  return json?.data?.warehouse;
}

/**
 * Fetch the authenticated user's explicit preferred_language from user_profiles
 */
export async function getUserLanguagePreference(): Promise<BusinessLanguage | null> {
  const res = await fetchWithAuth('/api/auth/preferences', {
    method: 'GET',
  });

  if (!res.ok) {
    return null;
  }

  const json = await res.json().catch(() => ({}));
  const lang = json?.data?.preferredLanguage;
  return lang === 'en' || lang === 'hi' || lang === 'mr' ? lang : null;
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

/**
 * Fetch active EMPLOYEE memberships and pending invitations for the current business (OWNER/ADMIN only)
 */
export async function getEmployees(): Promise<EmployeesListResponse> {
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

  return json.data;
}

/**
 * Fetch business-wide commodity catalogue (with optional name search and activeOnly filter)
 */
export async function getCommodities(
  search?: string,
  options?: { activeOnly?: boolean }
): Promise<{ commodities: BusinessCommodity[]; role?: string }> {
  const params = new URLSearchParams();
  const trimmed = search?.trim() || '';
  if (trimmed) {
    params.set('search', trimmed);
  }
  if (options?.activeOnly) {
    params.set('activeOnly', 'true');
  }
  const qs = params.toString();
  const query = qs ? `?${qs}` : '';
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
}

/**
 * Fetch commodities assigned to a specific warehouse
 */
export async function getWarehouseCommodities(
  warehouseId: string
): Promise<{ warehouseId: string; commodities: WarehouseCommodity[] }> {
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

  return json?.data?.commodity;
}

