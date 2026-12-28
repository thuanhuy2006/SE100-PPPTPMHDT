import { adminApiClient } from './api-client';
import type {
  RentalAgreement,
  AssignVehicleDto,
  CancelBookingDto,
  CancelBookingResponse,
  ModifyBookingDto,
  ModifyBookingResponse,
  QueryAgreementDto,
  StandardActionResponse,
  CreateBookingDto,
  BookingResponse,
  PaymentMethod,
  PaymentResponse,
} from '@shared/types';

export async function fetchRentalAgreements(query?: QueryAgreementDto): Promise<RentalAgreement[]> {
  const params = new URLSearchParams();
  if (query?.customerId) params.set('customerId', query.customerId);
  if (query?.pickupBranchId) params.set('pickupBranchId', query.pickupBranchId);
  if (query?.returnBranchId) params.set('returnBranchId', query.returnBranchId);
  if (query?.status) params.set('status', query.status);
  if (query?.paymentStatus) params.set('paymentStatus', query.paymentStatus);
  const qs = params.toString();
  return adminApiClient<RentalAgreement[]>(`/rental-agreements${qs ? `?${qs}` : ''}`);
}

export async function fetchRentalAgreementById(agreementId: string): Promise<RentalAgreement> {
  return adminApiClient<RentalAgreement>(`/rental-agreements/${agreementId}`);
}

export async function assignVehicleToAgreement(dto: AssignVehicleDto): Promise<StandardActionResponse> {
  return adminApiClient<StandardActionResponse>('/rental-agreements/assign-vehicle', {
    method: 'POST',
    body: JSON.stringify(dto),
  });
}

/** [NV-02] Sửa đơn trước khi giao xe. `preview`: chỉ tính số tiền sau khi sửa, không ghi gì. */
export async function modifyBooking(
  agreementId: string,
  dto: ModifyBookingDto,
  { preview = false } = {},
): Promise<ModifyBookingResponse> {
  return adminApiClient<ModifyBookingResponse>(
    `/rental-agreements/${agreementId}/modify${preview ? '/preview' : ''}`,
    { method: preview ? 'POST' : 'PUT', body: JSON.stringify(dto) },
  );
}

export async function cancelRentalAgreement(
  agreementId: string,
  dto: CancelBookingDto,
): Promise<CancelBookingResponse> {
  return adminApiClient<CancelBookingResponse>(`/rental-agreements/${agreementId}/cancel`, {
    method: 'PUT',
    body: JSON.stringify(dto),
  });
}

export async function confirmAgreementDeposit(
  agreementId: string,
  paymentMethod: Exclude<PaymentMethod, 'VNPAY'>,
  amount?: number,
): Promise<StandardActionResponse> {
  let depositAmount = amount;
  if (depositAmount === undefined) {
    const ag = await fetchRentalAgreementById(agreementId);
    depositAmount = Number(ag.deposit_amount);
  }
  await adminApiClient<PaymentResponse>('/payments', {
    method: 'POST',
    body: JSON.stringify({
      agreement_id: agreementId,
      transaction_type: 'DEPOSIT',
      payment_method: paymentMethod,
      amount: depositAmount,
    }),
  });
  return { success: true, message: 'Đã xác nhận tiền cọc' };
}

/**
 * [FE-ADMIN-02][FE-ADMIN-03] Ghi nhan thanh toan cho hop dong tai quay qua POST /payments.
 * VNPAY tra ve paymentUrl de khach quet/thanh toan.
 */
export async function recordAgreementPayment(params: {
  agreement_id: string;
  transaction_type: 'DEPOSIT' | 'RENTAL_PAYMENT' | 'SURCHARGE';
  payment_method: PaymentMethod;
  amount: number;
}): Promise<PaymentResponse> {
  return adminApiClient<PaymentResponse>('/payments', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

/**
 * [FE-ADMIN-02] Tao hop dong Walk-in tai quay qua POST /rental-agreements/booking.
 * immediate_checkout = true: khong coc, hop dong CONFIRMED, thu 100% truoc khi giao xe.
 * immediate_checkout = false: giu cho, thu coc theo cấu hình.
 */
export async function createWalkInBooking(dto: CreateBookingDto): Promise<BookingResponse> {
  return adminApiClient<BookingResponse>('/rental-agreements/booking', {
    method: 'POST',
    body: JSON.stringify({ ...dto, rental_channel: 'WALK_IN' }),
  });
}

/**
 * Gia han them so ngay thue (FR-12): kiem tra han bao hiem & nguong bao duong ODO
 */
export async function extendRentalAgreement(
  agreementId: string,
  extraDays: number,
): Promise<{ success: boolean; message: string; additionalAmount: number }> {
  const ag = await fetchRentalAgreementById(agreementId);
  const days = Math.max(1, Number(extraDays) || 1);
  const newReturn = new Date(new Date(ag.expected_return_at).getTime() + days * 86_400_000);
  const res = await adminApiClient<{
    success: boolean;
    message: string;
    additional_rental_amount: number;
    shortageWarning?: boolean;
  }>(`/rental-agreements/${agreementId}/extend`, {
    method: 'PUT',
    body: JSON.stringify({
      new_expected_return_at: newReturn.toISOString(),
      note: `Gia hạn thêm ${days} ngày tại quầy`,
    }),
  });
  const additional = Number(res.additional_rental_amount) || 0;
  return {
    success: res.success,
    message: res.shortageWarning
      ? `Đã gia hạn ${days} ngày (+${additional.toLocaleString('vi-VN')} đ). Lưu ý: chi nhánh có thể thiếu xe, quản lý đã được báo.`
      : `Đã gia hạn ${days} ngày (+${additional.toLocaleString('vi-VN')} đ, cộng vào số tiền còn lại)`,
    additionalAmount: additional,
  };
}

/**
 * Danh dau hop dong qua han (FR-17)
 */
export async function markAgreementOverdue(agreementId: string): Promise<StandardActionResponse> {
  // Backend danh gia qua han cho toan bo hop dong theo gio tra da hen + 2 gio
  const res = await adminApiClient<{ flaggedOverdue: string[]; incidentAgreements: string[] }>(
    '/rental-agreements/evaluate-overdue',
    { method: 'POST' },
  );
  const flagged = (res.flaggedOverdue || []).includes(agreementId);
  return {
    success: true,
    message: flagged
      ? 'Hợp đồng đã được đánh dấu quá hạn'
      : `Đã quét quá hạn: ${res.flaggedOverdue?.length || 0} hợp đồng quá hạn, hợp đồng này chưa quá mốc trả`,
  };
}
