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
import { readDocumentPhoto } from '@/lib/ocr-image';
import { isPromotionLive } from '@/lib/promotion';
import { apiClient, decodeJwt, getFreshAuthToken } from './api-client';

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
  refresh_token?: string;
  user: User;
  message?: string;
}

const errors = () => getDictionary().common.apiErrors;

/** [NV-06] Tỷ lệ cọc và thời gian giữ chỗ công khai (không cần đăng nhập). */
export async function getPublicSettings(): Promise<PublicSettings> {
  return apiClient<PublicSettings>('/settings/public');
}

export async function fetchBranches(): Promise<Branch[]> {
  return apiClient<Branch[]>('/branches');
}

export async function fetchVehicleModels(type?: string): Promise<VehicleModel[]> {
  const query = type ? `?type=${type}` : '';
  const res = await apiClient<VehicleModel[]>(`/vehicle-models${query}`);
  return Array.isArray(res) ? res : [];
}

export async function fetchVehicleModelById(modelId: string): Promise<VehicleModel> {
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
  const first = await checkAvailability(branchIds[0], modelId, pickupAt, returnAt);
  if (first.available) return { available: true, remainingSlots: first.remainingSlots };
  const others = first.alternatives?.alternativeBranches ?? [];
  return {
    available: others.length > 0,
    remainingSlots: others.reduce((sum, b) => sum + b.remainingSlots, 0),
  };
}

export async function createBooking(payload: CreateBookingDto): Promise<BookingResponse> {
  return apiClient<BookingResponse>('/rental-agreements/booking', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function getAgreementDetails(agreementId: string): Promise<RentalAgreement> {
  return apiClient<RentalAgreement>(`/rental-agreements/${agreementId}`);
}

/** Biên bản giao/nhận xe (ODO, 4 ảnh, phụ kiện, nhân viên). */
export async function getInspection(agreementId: string): Promise<AgreementInspection | null> {
  return apiClient<AgreementInspection>(`/operations/inspections/${agreementId}`);
}

/** Danh sach don thue cua khach hang dang dang nhap (moi nhat truoc). */
export async function fetchMyAgreements(customerId: string): Promise<RentalAgreement[]> {
  const list = await apiClient<RentalAgreement[]>(
    `/rental-agreements?customerId=${encodeURIComponent(customerId)}`,
  );
  return [...list].sort((a, b) => b.created_at.localeCompare(a.created_at));
}

/**
 * Khởi tạo thanh toán trực tuyến của khách hàng qua VNPAY (Backend chỉ cho CUSTOMER dùng VNPAY;
 * Tiền mặt / Chuyển khoản do nhân viên trạm xác nhận).
 * Trả về paymentUrl để redirect trình duyệt sang cổng VNPAY.
 */
export async function startVnPayPayment(params: {
  transaction_type: Extract<TransactionType, 'DEPOSIT' | 'RENTAL_PAYMENT' | 'DEBT_PAYMENT'>;
  amount: number;
  agreement_id?: string;
  debt_id?: string;
}): Promise<PaymentResponse> {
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
  const list = await apiClient<Promotion[]>('/promotions');
  return list.filter(isPromotionLive);
}

/** POST /promotions/validate — ném lỗi (message từ Backend) nếu mã không hợp lệ. */
export async function validatePromotion(dto: ApplyPromotionDto): Promise<PromotionCalculationResponse> {
  return apiClient<PromotionCalculationResponse>('/promotions/validate', {
    method: 'POST',
    body: JSON.stringify(dto),
  });
}

export async function fetchMyDebts(customerId: string): Promise<ReceivableDebt[]> {
  return apiClient<ReceivableDebt[]>(`/debts?customerId=${encodeURIComponent(customerId)}`);
}

// ---------------------------------------------------------
// CUSTOMER PROFILE & KYC
// ---------------------------------------------------------

export async function fetchCustomerProfile(customerId: string): Promise<Customer> {
  return apiClient<Customer>(`/customers/${customerId}`);
}

/** Gui ho so KYC: luon dua kyc_status ve PENDING de nhan vien duyet lai. */
export async function updateCustomerKyc(customerId: string, dto: UpdateCustomerDto): Promise<Customer> {
  const body: UpdateCustomerDto = { ...dto, kyc_status: 'PENDING' };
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
  const { text, photo } = await readDocumentPhoto(file, documentType);
  const form = new FormData();
  form.append('file', photo, 'giay-to.jpg');
  form.append('document_type', documentType);
  if (text) form.append('raw_text', text);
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
  const { client, uid } = await userSupabase();
  const ext = file.name.split('.').pop() || 'jpg';
  const path = `${uid}/${slot}-${Date.now()}.${ext}`;
  const { error } = await client.storage.from(KYC_BUCKET).upload(path, file, { upsert: true, contentType: file.type });
  if (error) throw new Error(errors().uploadFailed(error.message));
  return path;
}

/** Signed URL (1 giờ) cho ảnh KYC đã lưu; trả về nguyên giá trị nếu đã là URL http(s). */
export async function getKycImageUrl(pathOrUrl: string): Promise<string | null> {
  if (!pathOrUrl) return null;
  if (/^https?:\/\//.test(pathOrUrl)) return pathOrUrl;
  const { client } = await userSupabase();
  const { data } = await client.storage.from(KYC_BUCKET).createSignedUrl(pathOrUrl, 3600);
  return data?.signedUrl ?? null;
}

// ---------------------------------------------------------
// AUTHENTICATION APIS
// ---------------------------------------------------------

export async function loginApi(identifier: string, password: string): Promise<AuthResponse> {
  const res = await apiClient<any>('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ identifier, password }),
  });
  return res.data || res;
}

/** Gửi mã OTP 6 số về email để xác thực trước khi đăng ký. */
export async function sendRegisterOtpApi(email: string): Promise<void> {
  await apiClient<any>('/auth/otp/send', { method: 'POST', body: JSON.stringify({ email }) });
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
  const res = await apiClient<any>('/auth/register', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return res.data || res;
}

/** GET /auth/me — Backend trả UserProfileResponse; `profile` có cùng shape với User. */
export async function getMeApi(): Promise<{ type: User['type']; role: User['role']; profile: User }> {
  return apiClient('/auth/me');
}
