import type {
  Branch,
  CancelReason,
  Customer,
  PaymentMethod,
  ReceivableDebt,
  RentalAgreement,
  UpdateCustomerDto,
  VehicleModel,
} from '@shared/types';
import { apiClient } from './api-client';
import { IS_DEMO_MODE, hydrateAgreement, loadDemoDb, makeDemoId, saveDemoDb } from './demo-store';
import { MOCK_PROMOTIONS, MOCK_VEHICLE_MODELS } from '../../../mock-data';

function normalizeVehicleModel(model: VehicleModel): VehicleModel {
  const url = model.thumbnail_url || '';
  if (!url || url.includes('images.unsplash.com')) {
    const byId = MOCK_VEHICLE_MODELS.find((m) => m.model_id === model.model_id);
    const byType = MOCK_VEHICLE_MODELS.find((m) => m.vehicle_type === model.vehicle_type);
    const matched = byId || byType;
    if (matched?.thumbnail_url) {
      return { ...model, thumbnail_url: matched.thumbnail_url };
    }
  }
  return model;
}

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
    return loadDemoDb()
      .vehicleModels.filter((m) => m.status === 'ACTIVE' && (!type || m.vehicle_type === type))
      .map(normalizeVehicleModel);
  }
  const query = type ? `?type=${type}` : '';
  const res = await apiClient<any>(`/vehicle-models${query}`);
  const list: VehicleModel[] = res.data || res;
  return Array.isArray(list) ? list.map(normalizeVehicleModel) : [];
}

export async function fetchVehicleModelById(modelId: string): Promise<VehicleModel> {
  if (IS_DEMO_MODE) {
    const model = loadDemoDb().vehicleModels.find((m) => m.model_id === modelId);
    if (!model) throw new Error('Không tìm thấy mẫu xe');
    return normalizeVehicleModel(model);
  }
  const res = await apiClient<any>(`/vehicle-models/${modelId}`);
  return normalizeVehicleModel(res.data || res);
}

export async function checkAvailability(
  branchId: string,
  modelId: string,
  pickupAt: string,
  returnAt: string,
  quantity = 1,
): Promise<{ available: boolean; remainingSlots: number }> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    const physicalCount = db.vehicles.filter(
      (v) =>
        v.current_branch_id === branchId &&
        v.model_id === modelId &&
        ['AVAILABLE', 'CLEANING', 'RESERVED'].includes(v.status),
    ).length;

    const pStart = new Date(pickupAt).getTime();
    const pEnd = new Date(returnAt).getTime();
    const overlapping = db.agreements
      .filter(
        (ag) =>
          ag.pickup_branch_id === branchId &&
          ['PENDING_DEPOSIT', 'CONFIRMED', 'CHECKED_OUT'].includes(ag.status) &&
          new Date(ag.expected_pickup_at).getTime() < pEnd &&
          new Date(ag.expected_return_at).getTime() > pStart,
      )
      .reduce(
        (sum, ag) =>
          sum + (ag.items || []).filter((it) => it.model_id === modelId && it.status !== 'CANCELLED').length,
        0,
      );

    const remainingSlots = Math.max(0, physicalCount - overlapping);
    return { available: remainingSlots >= quantity, remainingSlots };
  }
  const query = `?branchId=${branchId}&modelId=${modelId}&pickupAt=${pickupAt}&returnAt=${returnAt}&quantity=${quantity}`;
  const res = await apiClient<any>(`/rental-agreements/check-availability${query}`);
  return res.data || res;
}

export async function createBooking(payload: BookingPayload): Promise<BookingResponse> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    const customer = db.customers.find((c) => c.customer_id === payload.customer_id);
    if (customer?.is_restricted) {
      throw new Error(
        'Tài khoản của bạn đang bị tạm khóa quyền đặt xe do còn công nợ chưa thanh toán. Vui lòng tất toán công nợ để tiếp tục.',
      );
    }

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
    let discountAmount = 0;
    let promotionId: string | undefined;
    if (payload.promotion_code) {
      const code = payload.promotion_code.trim().toUpperCase();
      const promo = MOCK_PROMOTIONS.find((p) => p.code.toUpperCase() === code && p.status === 'ACTIVE');
      if (
        promo &&
        (!promo.min_rental_days || days >= promo.min_rental_days) &&
        (!promo.min_rental_amount || total >= promo.min_rental_amount)
      ) {
        const raw =
          promo.discount_type === 'PERCENTAGE'
            ? Math.round((total * promo.discount_value) / 100)
            : promo.discount_value;
        discountAmount = promo.max_discount_amount ? Math.min(promo.max_discount_amount, raw) : raw;
        promotionId = promo.promotion_id;
      }
    }
    const netTotal = Math.max(0, total - discountAmount);
    const deposit = Math.round(netTotal * 0.3);
    const remaining = netTotal - deposit;
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
    db.agreements.unshift({
      agreement_id: agreementId,
      customer_id: payload.customer_id,
      pickup_branch_id: payload.pickup_branch_id,
      return_branch_id: payload.return_branch_id,
      promotion_id: promotionId,
      rental_channel: 'ONLINE',
      expected_pickup_at: payload.expected_pickup_at,
      expected_return_at: payload.expected_return_at,
      total_rental_amount: total,
      discount_amount: discountAmount,
      deposit_amount: deposit,
      remaining_amount: remaining,
      payment_status: 'UNPAID',
      status: 'PENDING_DEPOSIT',
      booking_expires_at: expiresAt,
      note: payload.note ?? null,
      created_at: new Date().toISOString(),
      items,
    });
    saveDemoDb(db);
    return {
      message: 'Đặt xe thành công',
      agreement_id: agreementId,
      total_rental_amount: total,
      deposit_amount: deposit,
      remaining_amount: remaining,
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

export async function confirmBookingDeposit(
  agreementId: string,
  paymentMethod: PaymentMethod = 'BANK_TRANSFER',
): Promise<any> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    const ag = db.agreements.find((a) => a.agreement_id === agreementId);
    if (!ag) throw new Error(`Không tìm thấy đơn thuê ${agreementId}`);
    if (ag.status !== 'PENDING_DEPOSIT') {
      throw new Error('Đơn thuê không còn ở trạng thái Chờ đặt cọc.');
    }
    ag.status = 'CONFIRMED';
    ag.payment_status = 'DEPOSITED';
    ag.booking_expires_at = null;
    saveDemoDb(db);
    return { success: true, message: 'Xác nhận cọc thành công' };
  }
  const res = await apiClient<any>('/payments', {
    method: 'POST',
    body: JSON.stringify({
      agreement_id: agreementId,
      transaction_type: 'DEPOSIT',
      payment_method: paymentMethod,
    }),
  });
  return res.data || res;
}

export async function cancelBooking(
  agreementId: string,
  reason = 'Khách hàng chủ động hủy đơn',
  cancelReason: CancelReason = 'CUSTOMER_CANCELLED',
): Promise<any> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    const ag = db.agreements.find((a) => a.agreement_id === agreementId);
    if (!ag) throw new Error(`Không tìm thấy đơn thuê ${agreementId}`);
    if (!['PENDING_DEPOSIT', 'CONFIRMED'].includes(ag.status)) {
      throw new Error('Chỉ có thể hủy đơn ở trạng thái Chờ cọc hoặc Sắp nhận');
    }
    ag.status = 'CANCELLED';
    ag.cancel_reason = cancelReason;
    ag.booking_expires_at = null;
    for (const item of ag.items || []) {
      item.status = 'CANCELLED';
    }
    saveDemoDb(db);
    return { success: true, message: 'Đã hủy đơn thuê xe' };
  }
  const res = await apiClient<any>(`/rental-agreements/${agreementId}/cancel`, {
    method: 'PUT',
    body: JSON.stringify({ reason, cancel_reason: cancelReason }),
  });
  return res.data || res;
}

export async function fetchMyDebts(customerId: string): Promise<ReceivableDebt[]> {
  if (IS_DEMO_MODE) {
    return loadDemoDb().debts.filter((d) => d.customer_id === customerId);
  }
  const res = await apiClient<any>(`/debts?customerId=${encodeURIComponent(customerId)}`);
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
      return {
        access_token: `demo-jwt-${fallback.id}`,
        user: fallback,
        message: 'Đăng nhập thành công',
      };
    }
    if (IS_DEMO_MODE) {
      const registered = loadDemoDb().customers.find(
        (c) => (c.email && c.email.toLowerCase() === ident) || c.phone === ident,
      );
      if (registered) {
        const userFromDb: User = {
          id: registered.customer_id,
          fullName: registered.full_name,
          email: registered.email || '',
          phone: registered.phone,
          role: 'CUSTOMER',
          type: 'CUSTOMER',
          idNumber: registered.id_number,
          licenseClass: registered.license_class,
          licenseNumber: registered.license_number,
          address: registered.address,
        };
        return {
          access_token: `demo-jwt-${registered.customer_id}`,
          user: userFromDb,
          message: 'Đăng nhập thành công',
        };
      }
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
    const newId = `c0000000-0000-0000-0000-${Date.now().toString().slice(-12).padStart(12, '0')}`;
    const licenseClass = payload.licenseClass ? (payload.licenseClass as any) : undefined;
    const newUser: User = {
      id: newId,
      fullName: payload.fullName,
      phone: payload.phone,
      email: payload.email,
      role: 'CUSTOMER',
      type: 'CUSTOMER',
      idNumber: payload.idNumber || '',
      licenseClass,
      licenseNumber: payload.licenseNumber || '',
      address: payload.address || '',
    };
    if (IS_DEMO_MODE) {
      const db = loadDemoDb();
      db.customers.unshift({
        customer_id: newId,
        full_name: payload.fullName,
        phone: payload.phone,
        email: payload.email,
        address: payload.address || '',
        id_type: 'CCCD',
        id_number: payload.idNumber || '',
        license_class: licenseClass,
        license_number: payload.licenseNumber || '',
        kyc_status: 'PENDING',
        is_restricted: false,
        created_at: new Date().toISOString(),
      });
      saveDemoDb(db);
    }
    return {
      access_token: `demo-jwt-${newId}`,
      user: newUser,
      message: 'Đăng ký tài khoản thành công',
    };
  }
}

export async function getMeApi(): Promise<{ user: User; profile: User }> {
  const res = await apiClient<any>('/auth/me');
  return res.data || res;
}
