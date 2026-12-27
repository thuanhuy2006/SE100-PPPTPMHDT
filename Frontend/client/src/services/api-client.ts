/**
 * ============================================================================
 * API CLIENT FOR CLIENT WEB (PORT 3000)
 * ============================================================================
 * Base HTTP wrapper configured to call the NestJS backend at /api/v1.
 * Automatically attaches the Bearer JWT token if available in localStorage.
 * On 401 for an authenticated request: clears the session and redirects to /login.
 * ============================================================================
 */
export const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api/v1';

/** Error mang theo HTTP status để UI phân biệt lỗi nghiệp vụ (400/403/409) với lỗi mạng. */
export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    /** Body lỗi gốc từ backend (vd. 409 hết xe kèm `alternatives`). */
    public readonly body?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export async function apiClient<T>(
  endpoint: string,
  options: RequestInit = {},
): Promise<T> {
  const url = `${API_BASE_URL}${endpoint.startsWith('/') ? endpoint : `/${endpoint}`}`;

  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && !(options.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }

  // Attach JWT Bearer token if user is signed in
  let token: string | null = null;
  if (typeof window !== 'undefined') {
    // Ngôn ngữ đang chọn, để BE trả thông báo đúng tiếng. Đọc thẳng localStorage để đúng ngay từ request đầu.
    headers.set('Accept-Language', localStorage.getItem('lang') === 'en' ? 'en' : 'vi');
    token = localStorage.getItem('auth_token');
    if (token && !headers.has('Authorization')) {
      headers.set('Authorization', `Bearer ${token}`);
    }
  }

  const response = await fetch(url, {
    ...options,
    headers,
  });

  if (!response.ok) {
    const errorBody = await response.json().catch(() => null);
    // NestJS ValidationPipe trả message dạng mảng
    const raw = errorBody?.message;
    const message = Array.isArray(raw) ? raw.join('; ') : raw || `API error with status ${response.status}`;

    // Token hết hạn / không hợp lệ -> xóa phiên và chuyển về /login
    if (response.status === 401 && token && typeof window !== 'undefined') {
      localStorage.removeItem('auth_token');
      localStorage.removeItem('auth_user');
      if (!window.location.pathname.startsWith('/login')) {
        const next = encodeURIComponent(window.location.pathname + window.location.search);
        window.location.href = `/login?next=${next}`;
      }
    }

    throw new ApiError(message, response.status, errorBody);
  }

  return response.json();
}
