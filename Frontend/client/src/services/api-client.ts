/**
 * ============================================================================
 * API CLIENT FOR CLIENT WEB (PORT 3000)
 * ============================================================================
 * Base HTTP wrapper configured to call the NestJS backend at /api/v1.
 * Automatically attaches the Bearer JWT token if available in localStorage.
 * On 401 for an authenticated request: renews the session once and resends the request;
 * only when the session cannot be renewed does it clear the session and redirect to /login.
 * ============================================================================
 */
import type { AuthSessionResponse } from '@shared/types';
import { getDictionary } from '@/i18n/LanguageContext';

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

const TOKEN_KEY = 'auth_token';
const REFRESH_KEY = 'auth_refresh_token';
export const USER_KEY = 'auth_user';

export function getAuthToken(): string | null {
  return typeof window === 'undefined' ? null : localStorage.getItem(TOKEN_KEY);
}

export function saveAuthTokens(accessToken: string, refreshToken?: string): void {
  localStorage.setItem(TOKEN_KEY, accessToken);
  if (refreshToken) localStorage.setItem(REFRESH_KEY, refreshToken);
  else localStorage.removeItem(REFRESH_KEY);
}

export function clearAuthSession(): void {
  [TOKEN_KEY, REFRESH_KEY, USER_KEY].forEach((key) => localStorage.removeItem(key));
}

/** Các request cùng gặp 401 dùng chung một lần gia hạn, vì refresh token chỉ dùng được một lần. */
let refreshing: Promise<void> | null = null;

/**
 * [BE3-13] Đổi refresh token lấy phiên mới qua POST /auth/refresh. Refresh token hết hiệu lực thì
 * giữ nguyên token cũ (nơi gọi sẽ đăng xuất); lỗi mạng hoặc máy chủ thì ném lỗi, không đăng xuất.
 */
async function refreshSession(): Promise<void> {
  const refreshToken = localStorage.getItem(REFRESH_KEY);
  if (!refreshToken) return;

  const response = await fetch(`${API_BASE_URL}/auth/refresh`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refresh_token: refreshToken }),
  }).catch(() => null);
  if (!response || response.status === 429 || response.status >= 500) {
    throw new ApiError(getDictionary().common.apiErrors.refreshFailed, response?.status ?? 0);
  }
  if (!response.ok) return;
  const session: AuthSessionResponse = await response.json();
  // Khách đăng xuất (hoặc tab khác gia hạn xong) trong lúc chờ thì không ghi đè.
  if (localStorage.getItem(REFRESH_KEY) !== refreshToken) return;
  saveAuthTokens(session.access_token, session.refresh_token || refreshToken);
}

/** Gia hạn khi `token` vừa bị từ chối hoặc sắp hết hạn. Trả về token mới, hoặc null nếu không gia hạn được. */
async function renewToken(token: string): Promise<string | null> {
  // Token đã khác thì request hoặc tab khác vừa gia hạn xong, chỉ cần dùng lại.
  if (getAuthToken() === token) {
    refreshing ??= refreshSession().finally(() => {
      refreshing = null;
    });
    await refreshing;
  }
  const current = getAuthToken();
  return current && current !== token ? current : null;
}

/** Token còn hạn cho nơi không đi qua apiClient (tải ảnh thẳng lên Supabase Storage). */
export async function getFreshAuthToken(): Promise<string | null> {
  const token = getAuthToken();
  if (!token) return null;
  const { exp } = decodeJwt(token);
  if (!exp || exp * 1000 > Date.now() + 60_000) return token;
  return (await renewToken(token)) ?? token;
}

export function decodeJwt(token: string): { sub?: string; exp?: number } {
  return JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
}

export async function apiClient<T>(
  endpoint: string,
  options: RequestInit = {},
  retried = false,
): Promise<T> {
  const url = `${API_BASE_URL}${endpoint.startsWith('/') ? endpoint : `/${endpoint}`}`;

  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && !(options.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }

  // Attach JWT Bearer token if user is signed in
  const token = getAuthToken();
  if (typeof window !== 'undefined') {
    // Ngôn ngữ đang chọn, để BE trả thông báo đúng tiếng. Đọc thẳng localStorage để đúng ngay từ request đầu.
    headers.set('Accept-Language', localStorage.getItem('lang') === 'en' ? 'en' : 'vi');
    if (token && !headers.has('Authorization')) {
      headers.set('Authorization', `Bearer ${token}`);
    }
  }

  const response = await fetch(url, {
    ...options,
    headers,
  });

  // Bỏ qua 401 do sai mật khẩu
  const sessionRejected = response.status === 401 && !!token && !endpoint.startsWith('/auth/login');
  if (sessionRejected && !retried && (await renewToken(token))) {
    return apiClient<T>(endpoint, options, true);
  }

  if (!response.ok) {
    const errorBody = await response.json().catch(() => null);
    // NestJS ValidationPipe trả message dạng mảng
    const raw = errorBody?.message;
    const message = Array.isArray(raw) ? raw.join('; ') : raw || `API error with status ${response.status}`;

    // Không gia hạn được -> xóa phiên và chuyển về /login (một lần, khi nhiều request cùng lỗi)
    if (sessionRejected && getAuthToken() === token) {
      clearAuthSession();
      if (!window.location.pathname.startsWith('/login')) {
        const next = encodeURIComponent(window.location.pathname + window.location.search);
        window.location.href = `/login?next=${next}`;
      }
    }

    throw new ApiError(message, response.status, errorBody);
  }

  return response.json();
}
