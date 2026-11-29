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

