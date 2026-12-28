import { adminApiClient, setAdminToken, setAdminUser, clearAdminAuth } from './api-client';

export interface LoginResponse {
  access_token: string;
  /** Có khi backend hỗ trợ gia hạn phiên (BE3-13) */
  refresh_token?: string;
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

export async function loginAdmin(
  identifier: string,
  password: string,
  rememberMe = true,
): Promise<LoginResponse> {
  const data = await adminApiClient<LoginResponse>('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ identifier, password }),
  });

  if (data?.access_token) {
    setAdminToken(data.access_token, rememberMe, data.refresh_token);
    setAdminUser(data.user, rememberMe);
  }

  return data;
}

export async function fetchCurrentUserProfile(): Promise<any> {
  return adminApiClient('/auth/me');
}

export function logoutAdmin(): void {
  clearAdminAuth();
}
