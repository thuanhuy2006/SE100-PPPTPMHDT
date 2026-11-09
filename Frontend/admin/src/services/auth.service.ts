/**
 * ============================================================================
 * AUTH & SESSION SERVICE (ADMIN & OPERATIONS PORTAL)
 * ============================================================================
 * Direct connection to NestJS Auth Controller & Supabase Auth.
 * Manages JWT tokens, administrative sessions, and user profiles.
 * ============================================================================
 */

import { adminApiClient, setAdminToken, setAdminUser, clearAdminAuth } from './api-client';

export interface LoginResponse {
  access_token: string;
  user: {
    id: string;
    fullName: string;
    email: string;
    phone: string;
    role: 'ADMIN' | 'MANAGER' | 'STAFF' | 'CUSTOMER';
    type: 'STAFF' | 'CUSTOMER';
    branchId?: string | null;
  };
}

/**
 * Đăng nhập tài khoản nhân viên / quản trị viên qua Backend NestJS
 */
export async function loginAdmin(identifier: string, password: string): Promise<LoginResponse> {
  const data = await adminApiClient<LoginResponse>('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ identifier, password }),
  });

  if (data?.access_token) {
    setAdminToken(data.access_token);
    setAdminUser(data.user);
  }

  return data;
}

/**
 * Lấy thông tin hồ sơ của tài khoản đang đăng nhập
 */
export async function fetchCurrentUserProfile(): Promise<any> {
  return adminApiClient('/auth/me');
}

/**
 * Đăng xuất khỏi ca trực và xoá sạch phiên làm việc trên trình duyệt
 */
export function logoutAdmin(): void {
  clearAdminAuth();
}

