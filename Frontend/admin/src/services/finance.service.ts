import { adminApiClient } from './api-client';
import type { ConfirmRefundDto, PaymentTransaction, QueryPaymentDto } from '@shared/types';

/**
 * [FE-ADMIN-05] Nhat ky dong tien: GET /api/v1/payments (loc theo phuong thuc, loai, ngay).
 */
export async function fetchPaymentTransactions(
  query: QueryPaymentDto = {},
): Promise<PaymentTransaction[]> {
  const params = new URLSearchParams();
  (Object.entries(query) as [string, string | undefined][]).forEach(([key, value]) => {
    if (value) params.set(key, value);
  });
  const qs = params.toString();
  return adminApiClient<PaymentTransaction[]>(`/payments${qs ? `?${qs}` : ''}`);
}

/**
 * [FE-ADMIN-03] Xem một giao dịch: GET /api/v1/payments/:id.
 * Dùng để chờ VNPAY báo thanh toán thành công trước khi giao xe.
 */
export async function fetchPaymentTransaction(transactionId: string): Promise<PaymentTransaction> {
  return adminApiClient<PaymentTransaction>(`/payments/${encodeURIComponent(transactionId)}`);
}

/**
 * [FE-ADMIN-05] Dao giao dich nhap sai: POST /api/v1/payments/:id/reverse (chi ADMIN/MANAGER).
 * Backend giu nguyen ban ghi goc va sinh dong REVERSAL lien ket qua related_transaction_id.
 */
export async function reversePaymentTransaction(
  transactionId: string,
  reason: string,
): Promise<PaymentTransaction> {
  const trimmed = reason.trim();
  if (!trimmed) throw new Error('Bắt buộc nhập lý do đảo giao dịch');

  return adminApiClient<PaymentTransaction>(`/payments/${transactionId}/reverse`, {
    method: 'POST',
    body: JSON.stringify({ reason: trimmed }),
  });
}

/**
 * [NV-03] Hoàn qua VNPAY: POST /api/v1/payments/:id/refund-vnpay (chỉ ADMIN/MANAGER).
 * Gọi thành công chưa chắc đã hoàn xong, phải đọc trạng thái của giao dịch trả về.
 */
export async function refundViaVnPay(transactionId: string): Promise<PaymentTransaction> {
  return adminApiClient<PaymentTransaction>(`/payments/${transactionId}/refund-vnpay`, { method: 'POST' });
}

/** [NV-03] Xác nhận đã trả lại tiền cho khách: POST /api/v1/payments/:id/confirm-refund (chỉ ADMIN/MANAGER). */
export async function confirmRefund(transactionId: string, dto: ConfirmRefundDto): Promise<PaymentTransaction> {
  return adminApiClient<PaymentTransaction>(`/payments/${transactionId}/confirm-refund`, {
    method: 'POST',
    body: JSON.stringify(dto),
  });
}

/** Giao dich lam giam quy thuc thu (REVERSAL, REFUND) */
export function isOutflowTransaction(tx: Pick<PaymentTransaction, 'transaction_type'>): boolean {
  return tx.transaction_type === 'REVERSAL' || tx.transaction_type === 'REFUND';
}

/** So tien co dau: + thu vao, - cho REVERSAL/REFUND */
export function signedTransactionAmount(tx: PaymentTransaction): number {
  const amount = Number(tx.amount || 0);
  return isOutflowTransaction(tx) ? -amount : amount;
}
