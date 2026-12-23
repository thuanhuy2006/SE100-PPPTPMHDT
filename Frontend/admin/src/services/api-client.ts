/**
 * ============================================================================
 * API CLIENT FOR ADMIN & OPERATIONS PORTAL (PORT 3001)
 * ============================================================================
 * Base HTTP client configured to call NestJS backend with Bearer token.
 * Automatically injects JWT token from localStorage or session.
 * ============================================================================
 */

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api/v1';

export const AUTH_TOKEN_KEY = 'motorental_admin_token';
export const AUTH_USER_KEY = 'motorental_admin_user';

export function getAdminToken(): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem(AUTH_TOKEN_KEY) || sessionStorage.getItem(AUTH_TOKEN_KEY);
}

export function setAdminToken(token: string, remember = true): void {
  if (typeof window === 'undefined') return;
  if (remember) {
    localStorage.setItem(AUTH_TOKEN_KEY, token);
    sessionStorage.removeItem(AUTH_TOKEN_KEY);
  } else {
    sessionStorage.setItem(AUTH_TOKEN_KEY, token);
    localStorage.removeItem(AUTH_TOKEN_KEY);
  }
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
  localStorage.removeItem(AUTH_TOKEN_KEY);
  localStorage.removeItem(AUTH_USER_KEY);
  sessionStorage.removeItem(AUTH_TOKEN_KEY);
  sessionStorage.removeItem(AUTH_USER_KEY);
}

export async function adminApiClient<T>(
  endpoint: string,
  options: RequestInit = {},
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

    // Phiên hết hạn: xóa phiên và về trang đăng nhập. Bỏ qua 401 do sai mật khẩu, và chỉ
    // chuyển trang một lần khi nhiều request cùng lỗi (lần đầu đã xóa user khỏi storage).
    if (
      response.status === 401 &&
      !endpoint.startsWith('/auth/login') &&
      getAdminUser() &&
      getAdminToken() === token
    ) {
      clearAdminAuth();
      window.location.replace('/login?expired=1');
    }

    if (response.status === 413) {
      // Ảnh biên bản gửi dạng data URL trong JSON; backend hiện giới hạn body mặc định 100kb
      throw new Error(
        'Dữ liệu gửi lên (ảnh biên bản) vượt giới hạn dung lượng của máy chủ. Backend cần nâng giới hạn body hoặc có API tải ảnh riêng.',
      );
    }

    if (!response.ok) {
      const errorBody = await response.json().catch(() => null);
      throw new Error(
        errorBody?.message || `Lỗi API (${response.status}): ${response.statusText}`,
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
