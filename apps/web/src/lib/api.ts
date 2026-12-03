import { supabase } from './supabase';

export type BusinessType = 'DAL_MILL' | 'TRADING' | 'BOTH';
export type BusinessLanguage = 'en' | 'hi' | 'mr';

export interface BusinessData {
  id: string;
  name: string;
  businessType: BusinessType;
  defaultLanguage: BusinessLanguage;
  role: string;
}

export interface BusinessStatusResponse {
  hasBusiness: boolean;
  business: BusinessData | null;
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
}

export interface WarehousePayload {
  name: string;
  address?: string;
  city?: string;
  state?: string;
  storageFocus?: string;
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

