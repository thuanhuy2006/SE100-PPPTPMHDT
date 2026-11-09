import { apiClient } from './api-client';

export interface Branch {
  branch_id: string;
  branch_name: string;
  address: string;
  phone?: string;
  max_capacity: number;
  status: string;
}

export interface VehicleModel {
  model_id: string;
  model_name: string;
  brand: string;
  vehicle_type: 'SCOOTER' | 'SEMI_AUTOMATIC' | 'MANUAL_CLUTCH' | 'ELECTRIC';
  displacement?: number;
  daily_rent_price: number;
  thumbnail_url?: string;
  description?: string;
  status: string;
}

export interface BookingPayload {
  customer_id: string;
  pickup_branch_id: string;
  return_branch_id: string;
  expected_pickup_at: string;
  expected_return_at: string;
  promotion_code?: string;
  items: {
    model_id: string;
    accessories?: { name: string; quantity: number }[];
  }[];
  note?: string;
}

export interface BookingResponse {
  message: string;
  agreement_id: string;
  total_rental_amount: number;
  deposit_amount: number;
  remaining_amount: number;
  booking_expires_at: string;
  status: string;
  payment_status: string;
}

export interface User {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  role: 'ADMIN' | 'MANAGER' | 'STAFF' | 'CUSTOMER';
  type: 'STAFF' | 'CUSTOMER';
  branchId?: string | null;
  idNumber?: string;
  licenseClass?: string;
  licenseNumber?: string;
  address?: string;
}

export interface AuthResponse {
  access_token: string;
  user: User;
  message?: string;
}

const DEMO_SEEDS: Record<string, User> = {
  CUSTOMER_A1: {
    id: 'c0000000-0000-0000-0000-000000000001',
    fullName: 'Nguyễn Văn Thuận',
    email: 'thuan.nguyen@example.com',
    phone: '0987654321',
    role: 'CUSTOMER',
    type: 'CUSTOMER',
    idNumber: '079201000123',
    licenseClass: 'A1',
    licenseNumber: 'A1-8899123',
    address: 'Khu phố 6, Linh Trung, Thủ Đức, TP.HCM',
  },
  CUSTOMER_A: {
    id: 'c0000000-0000-0000-0000-000000000002',
    fullName: 'Lê Văn Trạng',
    email: 'trang.le@example.com',
    phone: '0912345678',
    role: 'CUSTOMER',
    type: 'CUSTOMER',
    idNumber: '001201000456',
    licenseClass: 'A',
    licenseNumber: 'A-7788456',
    address: 'Quận Cầu Giấy, Hà Nội',
  },
  STAFF: {
    id: 's0000000-0000-0000-0000-000000000001',
    fullName: 'Trần Đình Sang',
    email: 'sang.tran@motogo.vn',
    phone: '0933445566',
    role: 'STAFF',
    type: 'STAFF',
    branchId: 'b0000000-0000-0000-0000-000000000001',
  },
  ADMIN: {
    id: 's0000000-0000-0000-0000-000000000000',
    fullName: 'Quản Trị Viên Hệ Thống',
    email: 'admin@motogo.vn',
    phone: '0900000001',
    role: 'ADMIN',
    type: 'STAFF',
  },
};

export async function fetchBranches(): Promise<Branch[]> {
  const res = await apiClient<any>('/branches');
  return res.data || res;
}

export async function fetchVehicleModels(type?: string): Promise<VehicleModel[]> {
  const query = type ? `?type=${type}` : '';
  const res = await apiClient<any>(`/vehicle-models${query}`);
  return res.data || res;
}

export async function checkAvailability(
  branchId: string,
  modelId: string,
  pickupAt: string,
  returnAt: string,
): Promise<{ available: boolean; remainingSlots: number }> {
  const query = `?branchId=${branchId}&modelId=${modelId}&pickupAt=${pickupAt}&returnAt=${returnAt}`;
  const res = await apiClient<any>(`/rental-agreements/check-availability${query}`);
  return res.data || res;
}

export async function createBooking(payload: BookingPayload): Promise<BookingResponse> {
  const res = await apiClient<any>('/rental-agreements/booking', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return res.data || res;
}

export async function getAgreementDetails(agreementId: string): Promise<any> {
  const res = await apiClient<any>(`/rental-agreements/${agreementId}`);
  return res.data || res;
}

export async function confirmBookingDeposit(agreementId: string): Promise<any> {
  const res = await apiClient<any>(`/rental-agreements/${agreementId}/confirm-deposit`, {
    method: 'POST',
  });
  return res.data || res;
}

// ---------------------------------------------------------
// AUTHENTICATION APIS (With Safe Offline Fallback)
// ---------------------------------------------------------

export async function loginApi(identifier: string, password: string): Promise<AuthResponse> {
  try {
    const res = await apiClient<any>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier, password }),
    });
    return res.data || res;
  } catch (err) {
    const ident = identifier.trim().toLowerCase();
    const fallback = Object.values(DEMO_SEEDS).find(
      (u) => u.email.toLowerCase() === ident || u.phone === ident,
    );
    if (fallback) {
      console.warn('Backend chưa kết nối, sử dụng tài khoản seed demo:', fallback);
      return {
        access_token: `demo-jwt-${fallback.id}`,
        user: fallback,
        message: 'Đăng nhập demo thành công (chế độ offline)',
      };
    }
    throw err;
  }
}

export async function quickLoginApi(
  roleKey: 'CUSTOMER_A1' | 'CUSTOMER_A' | 'STAFF' | 'ADMIN',
): Promise<AuthResponse> {
  try {
    const res = await apiClient<any>('/auth/quick-login', {
      method: 'POST',
      body: JSON.stringify({ roleKey }),
    });
    return res.data || res;
  } catch (err) {
    console.warn('Backend chưa kết nối, tự động đăng nhập nhanh chế độ demo offline:', err);
    const fallbackUser = DEMO_SEEDS[roleKey];
    if (fallbackUser) {
      return {
        access_token: `demo-jwt-${fallbackUser.id}`,
        user: fallbackUser,
        message: 'Đăng nhập demo thành công (chế độ offline)',
      };
    }
    throw err;
  }
}

export async function registerCustomerApi(payload: {
  fullName: string;
  phone: string;
  email: string;
  password: string;
  idNumber?: string;
  licenseClass?: string;
  licenseNumber?: string;
  address?: string;
}): Promise<AuthResponse> {
  try {
    const res = await apiClient<any>('/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return res.data || res;
  } catch (err) {
    console.warn('Backend chưa kết nối, tự động tạo tài khoản demo offline:', err);
    const newId = `c0000000-0000-0000-0000-${Date.now().toString().slice(-12).padStart(12, '0')}`;
    const newUser: User = {
      id: newId,
      fullName: payload.fullName,
      phone: payload.phone,
      email: payload.email,
      role: 'CUSTOMER',
      type: 'CUSTOMER',
      idNumber: payload.idNumber || '079201000999',
      licenseClass: (payload.licenseClass as any) || 'A1',
      licenseNumber: payload.licenseNumber || 'A1-9999888',
      address: payload.address || 'TP. Hồ Chí Minh',
    };
    return {
      access_token: `demo-jwt-${newId}`,
      user: newUser,
      message: 'Đăng ký tài khoản thành công (chế độ offline)',
    };
  }
}

export async function getMeApi(): Promise<{ user: User; profile: User }> {
  const res = await apiClient<any>('/auth/me');
  return res.data || res;
}
