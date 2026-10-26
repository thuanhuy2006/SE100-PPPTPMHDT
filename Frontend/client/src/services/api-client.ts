/**
 * ============================================================================
 * API CLIENT FOR CLIENT WEB (PORT 3000)
 * ============================================================================
 * Base HTTP wrapper configured to call the NestJS backend at /api/v1.
 * ============================================================================
 */
const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api/v1';

export async function apiClient<T>(
  endpoint: string,
  options: RequestInit = {},
): Promise<T> {
  const url = `${API_BASE_URL}${endpoint.startsWith('/') ? endpoint : `/${endpoint}`}`;

  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && !(options.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }

  // TODO [CLIENT-API-01]: Attach Supabase Auth Bearer JWT token if user is signed in

  const response = await fetch(url, {
    ...options,
    headers,
  });

  if (!response.ok) {
    const errorBody = await response.json().catch(() => null);
    throw new Error(errorBody?.message || `API error with status ${response.status}`);
  }

  return response.json();
}
