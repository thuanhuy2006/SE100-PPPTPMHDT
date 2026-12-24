import { adminApiClient, setAdminToken, setAdminUser, clearAdminAuth, getAdminUser } from './api-client';
import { IS_DEMO_MODE } from './demo-store';
import { MOCK_STAFF_ACCOUNTS } from '../../../mock-data';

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
  if (IS_DEMO_MODE) {
    const ident = identifier.trim().toLowerCase();
    const matched =
      Object.values(MOCK_STAFF_ACCOUNTS).find(
        (acc) => acc.email.toLowerCase() === ident || acc.phone === ident,
      ) ||
      (ident.includes('manager')
        ? MOCK_STAFF_ACCOUNTS.MANAGER
        : ident.includes('staff') || ident.includes('sang')
          ? MOCK_STAFF_ACCOUNTS.STAFF
          : MOCK_STAFF_ACCOUNTS.ADMIN);

    const demoResponse: LoginResponse = {
      access_token: `demo-jwt-${matched.id}`,
      user: matched,
    };
    setAdminToken(demoResponse.access_token, rememberMe);
    setAdminUser(demoResponse.user, rememberMe);
    return demoResponse;
  }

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

export async function quickLoginAdmin(
  role: 'ADMIN' | 'MANAGER' | 'STAFF',
  rememberMe = true,
): Promise<LoginResponse> {
  const account = MOCK_STAFF_ACCOUNTS[role];
  const response: LoginResponse = {
    access_token: `demo-jwt-${account.id}`,
    user: account,
  };
  setAdminToken(response.access_token, rememberMe);
  setAdminUser(response.user, rememberMe);
  return response;
}

export async function fetchCurrentUserProfile(): Promise<any> {
  if (IS_DEMO_MODE) {
    return getAdminUser() || MOCK_STAFF_ACCOUNTS.ADMIN;
  }
  return adminApiClient('/auth/me');
}

export function logoutAdmin(): void {
  clearAdminAuth();
}
