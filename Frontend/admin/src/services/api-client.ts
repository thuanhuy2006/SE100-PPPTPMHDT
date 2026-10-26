/**
 * ============================================================================
 * API CLIENT FOR ADMIN & OPERATIONS PORTAL (PORT 3001)
 * ============================================================================
 * Base HTTP client configured to call NestJS backend with Bearer token.
 * ============================================================================
 */
const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api/v1';

export async function adminApiClient<T>(
  endpoint: string,
  options: RequestInit = {},
): Promise<T> {
  const url = `${API_BASE_URL}${endpoint.startsWith('/') ? endpoint : `/${endpoint}`}`;

  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && !(options.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }

  // TODO [ADMIN-API-01]: Retrieve staff session token from Supabase Auth and attach:
  // headers.set('Authorization', `Bearer ${staffToken}`);

  const response = await fetch(url, {
    ...options,
    headers,
  });

  if (!response.ok) {
    const errorBody = await response.json().catch(() => null);
    throw new Error(errorBody?.message || `Admin API error with status ${response.status}`);
  }

  return response.json();
}
