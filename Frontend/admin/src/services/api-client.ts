/**
 * ============================================================================
 * API CLIENT FOR ADMIN & OPERATIONS PORTAL (PORT 3001)
 * ============================================================================
 * Base HTTP client configured to call NestJS backend with Bearer token.
 * Automatically injects JWT token from localStorage or session.
 * ============================================================================
 */

export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api/v1';

export const AUTH_TOKEN_KEY = 'motorental_admin_token';
export const AUTH_REFRESH_KEY = 'motorental_admin_refresh_token';
export const AUTH_USER_KEY = 'motorental_admin_user';

export function getAdminToken(): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem(AUTH_TOKEN_KEY) || sessionStorage.getItem(AUTH_TOKEN_KEY);
}

export function setAdminToken(token: string, remember = true, refreshToken?: string): void {
  if (typeof window === 'undefined') return;
  const [keep, drop] = remember
    ? [localStorage, sessionStorage]
    : [sessionStorage, localStorage];
  keep.setItem(AUTH_TOKEN_KEY, token);
  drop.removeItem(AUTH_TOKEN_KEY);
  drop.removeItem(AUTH_REFRESH_KEY);
  if (refreshToken) keep.setItem(AUTH_REFRESH_KEY, refreshToken);
  else keep.removeItem(AUTH_REFRESH_KEY);
}

export function getAdminUser(): any | null {
  if (typeof window === 'undefined') return null;
  const raw = localStorage.getItem(AUTH_USER_KEY) || sessionStorage.getItem(AUTH_USER_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function setAdminUser(user: any, remember = true): void {
  if (typeof window === 'undefined') return;
  const serialized = JSON.stringify(user);
  if (remember) {
    localStorage.setItem(AUTH_USER_KEY, serialized);
    sessionStorage.removeItem(AUTH_USER_KEY);
  } else {
    sessionStorage.setItem(AUTH_USER_KEY, serialized);
    localStorage.removeItem(AUTH_USER_KEY);
  }
}

/**
 * [FE-ADMIN-01] Chi nhanh bi khoa theo vai tro: MANAGER/STAFF chi thao tac tren chi nhanh
 * cua minh (user.branchId). ADMIN tra ve null (xem tat ca chi nhanh).
 */
export function getLockedBranchId(): string | null {
  const user = getAdminUser();
  if (!user || user.role === 'ADMIN') return null;
  return user.branchId || user.branch_id || null;
}

export function clearAdminAuth(): void {
  if (typeof window === 'undefined') return;
  for (const storage of [localStorage, sessionStorage]) {
    storage.removeItem(AUTH_TOKEN_KEY);
    storage.removeItem(AUTH_REFRESH_KEY);
    storage.removeItem(AUTH_USER_KEY);
  }
}

/** Các request cùng gặp 401 dùng chung một lần gia hạn, vì refresh token chỉ dùng được một lần */
let refreshing: Promise<void> | null = null;

/**
 * [BE3-13] Đổi refresh token lấy phiên mới qua POST /auth/refresh. Refresh token hết hiệu lực thì
 * giữ nguyên token cũ (nơi gọi sẽ đăng xuất); lỗi mạng hoặc máy chủ thì ném lỗi, không đăng xuất.
 */
async function refreshAdminSession(): Promise<void> {
  const remembered = localStorage.getItem(AUTH_REFRESH_KEY);
  const refreshToken = remembered || sessionStorage.getItem(AUTH_REFRESH_KEY);
  if (!refreshToken) return;

  const response = await fetch(`${API_BASE_URL}/auth/refresh`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refresh_token: refreshToken }),
  });
  if (response.status >= 500) {
    throw new Error('Chưa gia hạn được phiên đăng nhập do máy chủ đang lỗi. Vui lòng thử lại.');
  }
  if (!response.ok) return;
  const session = await response.json();
  setAdminToken(session.access_token, !!remembered, session.refresh_token || refreshToken);
}

/** Lỗi trả về từ backend, giữ mã HTTP để nơi gọi xử lý riêng (vd. 409: dữ liệu vừa đổi ở nơi khác). */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export async function adminApiClient<T>(
  endpoint: string,
  options: RequestInit = {},
  retried = false,
): Promise<T> {
  const url = `${API_BASE_URL}${endpoint.startsWith('/') ? endpoint : `/${endpoint}`}`;

  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && !(options.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }

  // Inject Bearer token if user is signed in
  const token = getAdminToken();
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  try {
    const response = await fetch(url, {
      ...options,
      headers,
    });

    // Bỏ qua 401 do sai mật khẩu
    if (response.status === 401 && !endpoint.startsWith('/auth/login')) {
      if (token && !retried) {
        // Token đã khác thì request hoặc tab khác vừa gia hạn xong, chỉ cần gửi lại
        if (getAdminToken() === token) {
          refreshing ??= refreshAdminSession().finally(() => {
            refreshing = null;
          });
          await refreshing;
        }
        const current = getAdminToken();
        if (current && current !== token) return await adminApiClient<T>(endpoint, options, true);
      }
      // Không gia hạn được: xóa phiên và về trang đăng nhập. Chỉ chuyển trang một lần khi
      // nhiều request cùng lỗi (lần đầu đã xóa user khỏi storage).
      if (getAdminUser() && getAdminToken() === token) {
        clearAdminAuth();
        window.location.replace('/login?expired=1');
      }
    }

    if (response.status === 413) {
      // Chỉ còn ảnh sự cố gửi thẳng trong JSON (backend chưa có API tải ảnh sự cố, việc BE1-13)
      throw new Error('Ảnh đính kèm vượt giới hạn dung lượng của máy chủ. Hãy bớt ảnh rồi thử lại.');
    }

    if (!response.ok) {
      const errorBody = await response.json().catch(() => null);
      throw new ApiError(
        errorBody?.message || `Lỗi API (${response.status}): ${response.statusText}`,
        response.status,
      );
    }

    return response.json();
  } catch (err: any) {
    // If backend connection refused
    if (err.name === 'TypeError' && err.message?.includes('fetch')) {
      throw new Error(
        'Không thể kết nối đến máy chủ Backend (Port 5000). Vui lòng kiểm tra lại dịch vụ Backend.',
      );
    }
    throw err;
  }
}
