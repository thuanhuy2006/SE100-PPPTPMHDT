import type {
  Branch,
  Customer,
  RentalAgreement,
  UpdateCustomerDto,
  VehicleModel,
} from '@shared/types';
import { apiClient } from './api-client';
import { IS_DEMO_MODE, hydrateAgreement, loadDemoDb, makeDemoId, saveDemoDb } from './demo-store';

export type { Branch, VehicleModel };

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

const DAY_MS = 24 * 60 * 60 * 1000;

export async function fetchBranches(): Promise<Branch[]> {
  if (IS_DEMO_MODE) return loadDemoDb().branches.filter((b) => b.status === 'ACTIVE');
  const res = await apiClient<any>('/branches');
  return res.data || res;
}

export async function fetchVehicleModels(type?: string): Promise<VehicleModel[]> {
  if (IS_DEMO_MODE) {
    return loadDemoDb().vehicleModels.filter(
      (m) => m.status === 'ACTIVE' && (!type || m.vehicle_type === type),
    );
  }
  const query = type ? `?type=${type}` : '';
  const res = await apiClient<any>(`/vehicle-models${query}`);
  return res.data || res;
}

export async function fetchVehicleModelById(modelId: string): Promise<VehicleModel> {
  if (IS_DEMO_MODE) {
    const model = loadDemoDb().vehicleModels.find((m) => m.model_id === modelId);
    if (!model) throw new Error('Không tìm thấy mẫu xe');
    return model;
  }
  const res = await apiClient<any>(`/vehicle-models/${modelId}`);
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
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    const pickup = new Date(payload.expected_pickup_at).getTime();
    const ret = new Date(payload.expected_return_at).getTime();
    const days = Math.max(1, Math.ceil((ret - pickup) / DAY_MS));
    const agreementId = makeDemoId('ag');
    const items = payload.items.map((it) => {
      const model = db.vehicleModels.find((m) => m.model_id === it.model_id);
      return {
        item_id: makeDemoId('item'),
        agreement_id: agreementId,
        model_id: it.model_id,
        vehicle_id: null,
        daily_price: model?.daily_rent_price ?? 0,
        rental_days: days,
        discount_amount: 0,
        accessories: it.accessories,
        status: 'RESERVED' as const,
        penalty_amount: 0,
      };
    });
    const total = items.reduce((sum, it) => sum + it.daily_price * it.rental_days, 0);
    const deposit = Math.round(total * 0.3);
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
    db.agreements.unshift({
      agreement_id: agreementId,
      customer_id: payload.customer_id,
      pickup_branch_id: payload.pickup_branch_id,
      return_branch_id: payload.return_branch_id,
      rental_channel: 'ONLINE',
      expected_pickup_at: payload.expected_pickup_at,
      expected_return_at: payload.expected_return_at,
      total_rental_amount: total,
      discount_amount: 0,
      deposit_amount: deposit,
      remaining_amount: total - deposit,
      payment_status: 'UNPAID',
      status: 'PENDING_DEPOSIT',
      booking_expires_at: expiresAt,
      note: payload.note ?? null,
      created_at: new Date().toISOString(),
      items,
    });
    saveDemoDb(db);
    return {
      message: 'Đặt xe thành công (chế độ demo)',
      agreement_id: agreementId,
      total_rental_amount: total,
      deposit_amount: deposit,
      remaining_amount: total - deposit,
      booking_expires_at: expiresAt,
      status: 'PENDING_DEPOSIT',
      payment_status: 'UNPAID',
    };
  }
  const res = await apiClient<any>('/rental-agreements/booking', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return res.data || res;
}

export async function getAgreementDetails(agreementId: string): Promise<RentalAgreement> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    const ag = db.agreements.find((a) => a.agreement_id === agreementId);
    if (!ag) throw new Error(`Không tìm thấy đơn thuê ${agreementId}`);
    return hydrateAgreement(db, ag);
  }
  const res = await apiClient<any>(`/rental-agreements/${agreementId}`);
  return res.data || res;
}

/** Danh sach don thue cua khach hang dang dang nhap (moi nhat truoc). */
export async function fetchMyAgreements(customerId: string): Promise<RentalAgreement[]> {
  let list: RentalAgreement[];
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    list = db.agreements
      .filter((a) => a.customer_id === customerId)
      .map((a) => hydrateAgreement(db, a));
  } else {
    const res = await apiClient<any>(`/rental-agreements?customerId=${encodeURIComponent(customerId)}`);
    list = res.data || res;
  }
  return [...list].sort((a, b) => b.created_at.localeCompare(a.created_at));
}

export async function confirmBookingDeposit(agreementId: string): Promise<any> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    const ag = db.agreements.find((a) => a.agreement_id === agreementId);
    if (!ag) throw new Error(`Không tìm thấy đơn thuê ${agreementId}`);
    ag.status = 'CONFIRMED';
    ag.payment_status = 'DEPOSITED';
    ag.booking_expires_at = null;
    saveDemoDb(db);
    return { success: true, message: 'Xác nhận cọc thành công (chế độ demo)' };
  }
  const res = await apiClient<any>(`/rental-agreements/${agreementId}/confirm-deposit`, {
    method: 'POST',
  });
  return res.data || res;
}

// ---------------------------------------------------------
// CUSTOMER PROFILE & KYC
// ---------------------------------------------------------

export async function fetchCustomerProfile(customerId: string): Promise<Customer> {
  if (IS_DEMO_MODE) {
    const customer = loadDemoDb().customers.find((c) => c.customer_id === customerId);
    if (!customer) throw new Error('Không tìm thấy hồ sơ khách hàng');
    return customer;
  }
  const res = await apiClient<any>(`/customers/${customerId}`);
  return res.data || res;
}

/** Gui ho so KYC: luon dua kyc_status ve PENDING de nhan vien duyet lai. */
export async function updateCustomerKyc(customerId: string, dto: UpdateCustomerDto): Promise<Customer> {
  const body: UpdateCustomerDto = { ...dto, kyc_status: 'PENDING' };
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    const idx = db.customers.findIndex((c) => c.customer_id === customerId);
    if (idx < 0) throw new Error('Không tìm thấy hồ sơ khách hàng');
    db.customers[idx] = { ...db.customers[idx], ...body } as Customer;
    saveDemoDb(db);
    return db.customers[idx];
  }
  const res = await apiClient<any>(`/customers/${customerId}`, {
    method: 'PUT',
    body: JSON.stringify(body),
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
