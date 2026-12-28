import type {
  AgreementInspection,
  ApplyPromotionDto,
  AvailabilityCheckResponse,
  Branch,
  BookingResponse,
  CancelBookingResponse,
  CancelReason,
  CreateBookingDto,
  Customer,
  ExtendRentalDto,
  ExtendRentalResponse,
  ModifyBookingDto,
  ModifyBookingResponse,
  OcrDocumentType,
  OcrExtractResponse,
  PaymentResponse,
  Promotion,
  PromotionCalculationResponse,
  PublicSettings,
  ReceivableDebt,
  ResetPasswordDto,
  VerifyOtpDto,
  RentalAgreement,
  TransactionType,
  UpdateCustomerDto,
  VehicleModel,
  VnPayCallbackResult,
} from '@shared/types';
import { createClient } from '@supabase/supabase-js';
import { getDictionary } from '@/i18n/LanguageContext';
import { isPromotionLive } from '@/lib/promotion';
import { apiClient, decodeJwt, getFreshAuthToken } from './api-client';
import { IS_DEMO_MODE, hydrateAgreement, loadDemoDb, makeDemoId, saveDemoDb } from './demo-store';
import { MOCK_PROMOTIONS } from '../../../mock-data';

export type { Branch, VehicleModel };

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
  /** Không có ở chế độ demo. */
  refresh_token?: string;
  user: User;
  message?: string;
}

const errors = () => getDictionary().common.apiErrors;

/** [NV-06] Tỷ lệ cọc và thời gian giữ chỗ công khai (không cần đăng nhập). */
export async function getPublicSettings(): Promise<PublicSettings> {
  if (IS_DEMO_MODE) {
    return { deposit_rate_percent: 30, booking_hold_minutes: 15 };
  }
  return apiClient<PublicSettings>('/settings/public');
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
  return apiClient<Branch[]>('/branches');
}

export async function fetchVehicleModels(type?: string): Promise<VehicleModel[]> {
  if (IS_DEMO_MODE) {
    return loadDemoDb()
      .vehicleModels.filter((m) => m.status === 'ACTIVE' && (!type || m.vehicle_type === type));
  }
  const query = type ? `?type=${type}` : '';
  const res = await apiClient<VehicleModel[]>(`/vehicle-models${query}`);
  return Array.isArray(res) ? res : [];
}

export async function fetchVehicleModelById(modelId: string): Promise<VehicleModel> {
  if (IS_DEMO_MODE) {
    const model = loadDemoDb().vehicleModels.find((m) => m.model_id === modelId);
    if (!model) throw new Error(errors().modelNotFound);
    return model;
  }
  return apiClient<VehicleModel>(`/vehicle-models/${modelId}`);
}

export async function checkAvailability(
  branchId: string,
  modelId: string,
  pickupAt: string,
  returnAt: string,
  quantity = 1,
  /** [FIX-07] Đơn đang sửa: xe đơn này đang giữ không bị tính là hết chỗ. */
  excludeAgreementId?: string,
): Promise<AvailabilityCheckResponse> {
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
          ag.agreement_id !== excludeAgreementId &&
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
  const query = new URLSearchParams({
    branchId,
    modelId,
    pickupAt,
    returnAt,
    quantity: String(quantity),
    ...(excludeAgreementId ? { excludeAgreementId } : {}),
  });
  return apiClient<AvailabilityCheckResponse>(`/rental-agreements/check-availability?${query}`);
}

/**
 * Tra một dòng xe ở mọi trạm. Backend chỉ nhận từng trạm, nhưng khi trạm đó hết xe thì trả luôn các trạm
 * khác còn xe, nên một lần gọi là đủ. Trạm đầu còn xe thì `remainingSlots` chỉ là số của trạm đó.
 */
export async function checkAvailabilityAnyBranch(
  branchIds: string[],
  modelId: string,
  pickupAt: string,
  returnAt: string,
): Promise<AvailabilityCheckResponse> {
  if (IS_DEMO_MODE) {
    const results = await Promise.all(branchIds.map((b) => checkAvailability(b, modelId, pickupAt, returnAt)));
    return {
      available: results.some((r) => r.available),
      remainingSlots: results.reduce((sum, r) => sum + r.remainingSlots, 0),
    };
  }
  const first = await checkAvailability(branchIds[0], modelId, pickupAt, returnAt);
  if (first.available) return { available: true, remainingSlots: first.remainingSlots };
  const others = first.alternatives?.alternativeBranches ?? [];
  return {
    available: others.length > 0,
    remainingSlots: others.reduce((sum, b) => sum + b.remainingSlots, 0),
  };
}

export async function createBooking(payload: CreateBookingDto): Promise<BookingResponse> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    const customer = db.customers.find((c) => c.customer_id === payload.customer_id);
    if (customer?.is_restricted) {
      throw new Error(
        errors().bookingRestricted,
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
    const promoResult = payload.promotion_code
      ? demoCalcPromotion({ code: payload.promotion_code, total_rental_amount: total, rental_days: days })
      : null;
    const discountAmount = promoResult?.discount_amount ?? 0;
    const promotionId = promoResult?.promotion_id;
    const netTotal = Math.max(0, total - discountAmount);
    const { deposit_rate_percent, booking_hold_minutes } = await getPublicSettings();
    const deposit = Math.round((netTotal * deposit_rate_percent) / 100);
    const remaining = netTotal - deposit;
    const expiresAt = new Date(Date.now() + booking_hold_minutes * 60 * 1000).toISOString();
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
      discount_amount: discountAmount,
      booking_expires_at: expiresAt,
    };
  }
  return apiClient<BookingResponse>('/rental-agreements/booking', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function getAgreementDetails(agreementId: string): Promise<RentalAgreement> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    const ag = db.agreements.find((a) => a.agreement_id === agreementId);
    if (!ag) throw new Error(errors().rentalNotFound(agreementId));
    return hydrateAgreement(db, ag);
  }
  return apiClient<RentalAgreement>(`/rental-agreements/${agreementId}`);
}

/** Biên bản giao/nhận xe (ODO, 4 ảnh, phụ kiện, nhân viên). Demo mode: không có dữ liệu riêng. */
export async function getInspection(agreementId: string): Promise<AgreementInspection | null> {
  if (IS_DEMO_MODE) return null;
  return apiClient<AgreementInspection>(`/operations/inspections/${agreementId}`);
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
    list = await apiClient<RentalAgreement[]>(
      `/rental-agreements?customerId=${encodeURIComponent(customerId)}`,
    );
  }
  return [...list].sort((a, b) => b.created_at.localeCompare(a.created_at));
}

/**
 * Khởi tạo thanh toán trực tuyến của khách hàng qua VNPAY (Backend chỉ cho CUSTOMER dùng VNPAY;
 * Tiền mặt / Chuyển khoản do nhân viên trạm xác nhận).
 * Real mode: trả về paymentUrl để redirect trình duyệt sang cổng VNPAY.
 * Demo mode: xác nhận ngay (không có paymentUrl).
 */
export async function startVnPayPayment(params: {
  transaction_type: Extract<TransactionType, 'DEPOSIT' | 'RENTAL_PAYMENT' | 'DEBT_PAYMENT'>;
  amount: number;
  agreement_id?: string;
  debt_id?: string;
}): Promise<PaymentResponse> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    if (params.transaction_type === 'DEPOSIT' && params.agreement_id) {
      const ag = db.agreements.find((a) => a.agreement_id === params.agreement_id);
      if (!ag) throw new Error(errors().rentalNotFound(params.agreement_id));
      if (ag.status !== 'PENDING_DEPOSIT') {
        throw new Error(errors().notAwaitingDeposit);
      }
      ag.status = 'CONFIRMED';
      ag.payment_status = 'DEPOSITED';
      ag.booking_expires_at = null;
    } else if (params.transaction_type === 'DEBT_PAYMENT' && params.debt_id) {
      const debt = db.debts.find((d) => d.debt_id === params.debt_id);
      if (!debt) throw new Error(errors().debtNotFound);
      debt.status = 'PAID';
      const stillOwes = db.debts.some((d) => d.customer_id === debt.customer_id && d.status === 'UNPAID');
      const customer = db.customers.find((c) => c.customer_id === debt.customer_id);
      if (customer && !stillOwes) customer.is_restricted = false;
    } else if (params.transaction_type === 'RENTAL_PAYMENT' && params.agreement_id) {
      const ag = db.agreements.find((a) => a.agreement_id === params.agreement_id);
      if (ag) ag.remaining_amount = Math.max(0, ag.remaining_amount - params.amount);
    }
    saveDemoDb(db);
    return {
      transaction_id: makeDemoId('tx'),
      agreement_id: params.agreement_id ?? null,
      debt_id: params.debt_id ?? null,
      transaction_type: params.transaction_type,
      payment_method: 'VNPAY',
      amount: params.amount,
      status: 'SUCCESS',
      created_at: new Date().toISOString(),
      paymentUrl: null,
    };
  }
  return apiClient<PaymentResponse>('/payments', {
    method: 'POST',
    body: JSON.stringify({ ...params, payment_method: 'VNPAY' }),
  });
}

/** Chuyển tiếp query string VNPAY trả về để Backend xác thực chữ ký HMAC-SHA512 và cập nhật giao dịch. */
export async function verifyVnPayReturn(queryString: string): Promise<VnPayCallbackResult> {
  const qs = queryString.startsWith('?') ? queryString.slice(1) : queryString;
  return apiClient<VnPayCallbackResult>(`/payments/vnpay-callback?${qs}`);
}

export async function cancelBooking(
  agreementId: string,
  reason = 'Khách hàng chủ động hủy đơn',
  cancelReason: CancelReason = 'CUSTOMER_CANCELLED',
): Promise<CancelBookingResponse> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    const ag = db.agreements.find((a) => a.agreement_id === agreementId);
    if (!ag) throw new Error(errors().rentalNotFound(agreementId));
    if (!['PENDING_DEPOSIT', 'CONFIRMED'].includes(ag.status)) {
      throw new Error(errors().cannotCancel);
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
  return apiClient<CancelBookingResponse>(`/rental-agreements/${agreementId}/cancel`, {
    method: 'PUT',
    body: JSON.stringify({ reason, cancel_reason: cancelReason }),
  });
}

/**
 * [FE-CLIENT-05] Sửa đặt chỗ trước ngày nhận (PENDING_DEPOSIT / CONFIRMED).
 * [NV-02] `preview`: chỉ tính số tiền sau khi sửa, không lưu.
 */
export async function modifyBooking(
  agreementId: string,
  dto: ModifyBookingDto,
  { preview = false } = {},
): Promise<ModifyBookingResponse> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    const ag = db.agreements.find((a) => a.agreement_id === agreementId);
    if (!ag) throw new Error(errors().rentalNotFound(agreementId));
    if (!['PENDING_DEPOSIT', 'CONFIRMED'].includes(ag.status)) {
      throw new Error(errors().cannotModify);
    }
    const pickupAt = dto.expected_pickup_at || ag.expected_pickup_at;
    const returnAt = dto.expected_return_at || ag.expected_return_at;
    const days = Math.max(1, Math.ceil((new Date(returnAt).getTime() - new Date(pickupAt).getTime()) / DAY_MS));
    const oldNet = ag.total_rental_amount - ag.discount_amount;
    // Như backend: xe giữ lại (cùng item_id, cùng dòng) giữ đơn giá đã chốt
    const newItems = (dto.items ?? ag.items ?? []).map((i) => {
      const old = ag.items?.find((o) => o.item_id === i.item_id);
      const listed = db.vehicleModels.find((m) => m.model_id === i.model_id)?.daily_rent_price ?? 0;
      return {
        ...(old ?? {
          item_id: makeDemoId('item'),
          agreement_id: agreementId,
          vehicle_id: null,
          discount_amount: 0,
          status: 'RESERVED' as const,
          penalty_amount: 0,
        }),
        model_id: i.model_id,
        daily_price: old?.model_id === i.model_id ? old.daily_price : listed,
        rental_days: days,
      };
    });
    const total = newItems.reduce((sum, i) => sum + i.daily_price * days, 0);
    const net = Math.max(0, total - ag.discount_amount);
    // Như backend: đơn đã cọc giữ nguyên tiền cọc; đơn chờ cọc giữ tỷ lệ của chính đơn cũ.
    const existingRate = oldNet > 0 ? Math.round((ag.deposit_amount / oldNet) * 100) : (await getPublicSettings()).deposit_rate_percent;
    const deposit = ag.status === 'CONFIRMED' ? ag.deposit_amount : Math.round((net * existingRate) / 100);
    const remaining = Math.max(0, net - deposit);
    Object.assign(ag, {
      pickup_branch_id: dto.pickup_branch_id || ag.pickup_branch_id,
      return_branch_id: dto.return_branch_id || ag.return_branch_id,
      expected_pickup_at: pickupAt,
      expected_return_at: returnAt,
      total_rental_amount: total,
      deposit_amount: deposit,
      remaining_amount: remaining,
    });
    ag.items = newItems;
    if (!preview) saveDemoDb(db);
    return {
      message: 'Booking modified successfully',
      agreement_id: agreementId,
      total_rental_amount: total,
      discount_amount: ag.discount_amount,
      price_difference: net - oldNet,
      deposit_amount: deposit,
      additional_deposit_required: 0,
      remaining_amount: remaining,
      refund_amount: Math.max(0, deposit - net),
    };
  }
  return apiClient<ModifyBookingResponse>(`/rental-agreements/${agreementId}/modify${preview ? '/preview' : ''}`, {
    method: preview ? 'POST' : 'PUT',
    body: JSON.stringify(dto),
  });
}

/** [FE-CLIENT-05] Gia hạn thêm ngày thuê khi đơn đang CHECKED_OUT. */
export async function extendRental(
  agreementId: string,
  dto: ExtendRentalDto,
): Promise<ExtendRentalResponse> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    const ag = db.agreements.find((a) => a.agreement_id === agreementId);
    if (!ag) throw new Error(errors().rentalNotFound(agreementId));
    if (ag.status !== 'CHECKED_OUT') throw new Error(errors().cannotExtend);
    const extraDays = Math.ceil(
      (new Date(dto.new_expected_return_at).getTime() - new Date(ag.expected_return_at).getTime()) / DAY_MS,
    );
    if (extraDays <= 0) throw new Error(errors().returnNotLater);
    const additional = (ag.items || []).reduce((sum, it) => sum + it.daily_price * extraDays, 0);
    for (const it of ag.items || []) it.rental_days += extraDays;
    ag.expected_return_at = dto.new_expected_return_at;
    ag.total_rental_amount += additional;
    ag.remaining_amount += additional;
    saveDemoDb(db);
    return {
      success: true,
      message: 'Rental extended successfully',
      agreement_id: agreementId,
      extra_days: extraDays,
      additional_rental_amount: additional,
      total_rental_amount: ag.total_rental_amount,
      remaining_amount: ag.remaining_amount,
      shortageWarning: false,
    };
  }
  return apiClient<ExtendRentalResponse>(`/rental-agreements/${agreementId}/extend`, {
    method: 'PUT',
    body: JSON.stringify(dto),
  });
}

// ---------------------------------------------------------
// PROMOTIONS
// ---------------------------------------------------------

/** Danh sách mã khuyến mãi đang hiệu lực (dùng để tự động chọn mã giảm nhiều nhất). */
export async function fetchActivePromotions(): Promise<Promotion[]> {
  const list = IS_DEMO_MODE ? MOCK_PROMOTIONS : await apiClient<Promotion[]>('/promotions');
  return list.filter(isPromotionLive);
}

function demoCalcPromotion(dto: ApplyPromotionDto): PromotionCalculationResponse {
  const code = dto.code.trim().toUpperCase();
  const promo = MOCK_PROMOTIONS.find((p) => p.code.toUpperCase() === code && p.status === 'ACTIVE');
  if (!promo) throw new Error(errors().promoInvalid);
  if (promo.min_rental_days && (dto.rental_days ?? 0) < promo.min_rental_days) {
    throw new Error(errors().promoMinDays(promo.min_rental_days));
  }
  if (promo.min_rental_amount && dto.total_rental_amount < promo.min_rental_amount) {
    throw new Error(errors().promoBelowMinimum);
  }
  const raw =
    promo.discount_type === 'PERCENTAGE'
      ? Math.round((dto.total_rental_amount * promo.discount_value) / 100)
      : promo.discount_value;
  const discount = Math.min(dto.total_rental_amount, promo.max_discount_amount ? Math.min(promo.max_discount_amount, raw) : raw);
  return {
    promotion_id: promo.promotion_id,
    code: promo.code,
    discount_amount: discount,
    final_amount: dto.total_rental_amount - discount,
  };
}

/** POST /promotions/validate — ném lỗi (message từ Backend) nếu mã không hợp lệ. */
export async function validatePromotion(dto: ApplyPromotionDto): Promise<PromotionCalculationResponse> {
  if (IS_DEMO_MODE) return demoCalcPromotion(dto);
  return apiClient<PromotionCalculationResponse>('/promotions/validate', {
    method: 'POST',
    body: JSON.stringify(dto),
  });
}

export async function fetchMyDebts(customerId: string): Promise<ReceivableDebt[]> {
  if (IS_DEMO_MODE) {
    return loadDemoDb().debts.filter((d) => d.customer_id === customerId);
  }
  return apiClient<ReceivableDebt[]>(`/debts?customerId=${encodeURIComponent(customerId)}`);
}

// ---------------------------------------------------------
// CUSTOMER PROFILE & KYC
// ---------------------------------------------------------

export async function fetchCustomerProfile(customerId: string): Promise<Customer> {
  if (IS_DEMO_MODE) {
    const customer = loadDemoDb().customers.find((c) => c.customer_id === customerId);
    if (!customer) throw new Error(errors().customerNotFound);
    return customer;
  }
  return apiClient<Customer>(`/customers/${customerId}`);
}

/** Gui ho so KYC: luon dua kyc_status ve PENDING de nhan vien duyet lai. */
export async function updateCustomerKyc(customerId: string, dto: UpdateCustomerDto): Promise<Customer> {
  const body: UpdateCustomerDto = { ...dto, kyc_status: 'PENDING' };
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    const idx = db.customers.findIndex((c) => c.customer_id === customerId);
    if (idx < 0) throw new Error(errors().customerNotFound);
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

/** [FE-CLIENT-06] POST /customers/ocr (multipart). Không ghi DB, chỉ trả dữ liệu để khách kiểm tra & sửa tay. */
export async function extractDocumentOcr(
  file: File,
  documentType: OcrDocumentType,
): Promise<OcrExtractResponse> {
  if (IS_DEMO_MODE) {
    return {
      success: false,
      document_type: documentType,
      provider: 'demo',
      confidence: 0,
      warning: 'Chế độ demo không hỗ trợ OCR, vui lòng nhập tay.',
    };
  }
  const form = new FormData();
  form.append('file', file);
  form.append('document_type', documentType);
  return apiClient<OcrExtractResponse>('/customers/ocr', { method: 'POST', body: form });
}

export const KYC_BUCKET = 'kyc-documents';

/** Supabase client chạy bằng JWT của khách (RLS Storage giới hạn theo thư mục auth.uid()). */
async function userSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const token = await getFreshAuthToken();
  if (!url || !anonKey) throw new Error(errors().supabaseNotConfigured);
  if (!token) throw new Error(errors().loginToUpload);
  const uid = decodeJwt(token).sub;
  const client = createClient(url, anonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return { client, uid };
}

/**
 * [FE-CLIENT-06] Tải ảnh giấy tờ lên bucket riêng tư `kyc-documents/<auth.uid()>/...`.
 * Trả về object path (lưu vào *_image_url); xem ảnh qua getKycImageUrl().
 */
export async function uploadKycImage(file: File, slot: string): Promise<string> {
  if (IS_DEMO_MODE) return `demo-upload/${file.name}`;
  const { client, uid } = await userSupabase();
  const ext = file.name.split('.').pop() || 'jpg';
  const path = `${uid}/${slot}-${Date.now()}.${ext}`;
  const { error } = await client.storage.from(KYC_BUCKET).upload(path, file, { upsert: true, contentType: file.type });
  if (error) throw new Error(errors().uploadFailed(error.message));
  return path;
}

/** Signed URL (1 giờ) cho ảnh KYC đã lưu; trả về nguyên giá trị nếu đã là URL http(s). */
export async function getKycImageUrl(pathOrUrl: string): Promise<string | null> {
  if (!pathOrUrl || pathOrUrl.startsWith('demo-upload/')) return null;
  if (/^https?:\/\//.test(pathOrUrl)) return pathOrUrl;
  const { client } = await userSupabase();
  const { data } = await client.storage.from(KYC_BUCKET).createSignedUrl(pathOrUrl, 3600);
  return data?.signedUrl ?? null;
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
    if (!IS_DEMO_MODE) throw err;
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
    {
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
          idNumber: registered.id_number ?? undefined,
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
  if (!IS_DEMO_MODE) throw new Error(errors().demoOnly);
  const fallbackUser = DEMO_SEEDS[roleKey];
  if (!fallbackUser) {
    throw new Error(errors().noDemoAccount(roleKey));
  }
  return {
    access_token: `demo-jwt-${fallbackUser.id}`,
    user: fallbackUser,
    message: 'Đăng nhập demo thành công (chế độ demo)',
  };
}

/** Gửi mã OTP 6 số về email để xác thực trước khi đăng ký. */
export async function sendRegisterOtpApi(email: string): Promise<void> {
  try {
    await apiClient<any>('/auth/otp/send', { method: 'POST', body: JSON.stringify({ email }) });
  } catch (err) {
    // Chế độ demo offline: bỏ qua, đăng ký demo không kiểm tra OTP
    if (!IS_DEMO_MODE) throw err;
  }
}

/** Quên mật khẩu: gửi OTP đặt lại mật khẩu về email (luôn thành công nếu email hợp lệ). */
export async function forgotPasswordApi(email: string): Promise<void> {
  await apiClient<any>('/auth/forgot-password', { method: 'POST', body: JSON.stringify({ email }) });
}

export async function verifyResetOtpApi(payload: VerifyOtpDto): Promise<void> {
  await apiClient<any>('/auth/verify-reset-otp', { method: 'POST', body: JSON.stringify(payload) });
}

export async function resetPasswordApi(payload: ResetPasswordDto): Promise<void> {
  await apiClient<any>('/auth/reset-password', { method: 'POST', body: JSON.stringify(payload) });
}

export async function registerCustomerApi(payload: {
  fullName: string;
  phone: string;
  email: string;
  password: string;
  otpCode: string;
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
    if (!IS_DEMO_MODE) throw err;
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
    {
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

/** GET /auth/me — Backend trả UserProfileResponse; `profile` có cùng shape với User. */
export async function getMeApi(): Promise<{ type: User['type']; role: User['role']; profile: User }> {
  return apiClient('/auth/me');
}
