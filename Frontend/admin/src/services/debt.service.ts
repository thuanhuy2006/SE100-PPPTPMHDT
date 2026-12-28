import { adminApiClient } from './api-client';
import type {
  ReceivableDebt,
  Customer,
  StandardActionResponse,
  CreateDebtDto,
  UpdateDebtDto,
  CancelDebtDto,
  PaymentMethod,
  PaymentResponse,
  SignedUploadUrlResponse,
  TrafficFineScanResult,
} from '@shared/types';
import { putPhoto } from '@/lib/image-upload';

export interface HydratedDebt extends ReceivableDebt {
  customer?: Customer;
}

export async function fetchDebts(customerId?: string, status?: string): Promise<HydratedDebt[]> {
  const params = new URLSearchParams();
  if (customerId) params.set('customerId', customerId);
  if (status) params.set('status', status);
  const qs = params.toString();
  return adminApiClient<HydratedDebt[]>(`/debts${qs ? `?${qs}` : ''}`);
}

export async function fetchDebtSummary(): Promise<{ total_unpaid_amount: number; count: number }> {
  return adminApiClient<{ total_unpaid_amount: number; count: number }>('/debts/summary');
}

// [FE-ADMIN-08] Thu no qua POST /payments (DEBT_PAYMENT); backend tu chuyen cong no sang PAID
export async function settleDebt(
  debtId: string,
  paymentMethod: PaymentMethod = 'CASH',
  amount?: number,
): Promise<StandardActionResponse> {
  let debtAmount = amount;
  if (debtAmount === undefined) {
    const debt = await adminApiClient<ReceivableDebt>(`/debts/${debtId}`);
    debtAmount = Number(debt.amount);
  }
  await adminApiClient<PaymentResponse>('/payments', {
    method: 'POST',
    body: JSON.stringify({
      debt_id: debtId,
      transaction_type: 'DEBT_PAYMENT',
      payment_method: paymentMethod,
      amount: debtAmount,
    }),
  });
  return { success: true, message: 'Đã gạch nợ thành công' };
}

/** [FE-ADMIN-19] Ảnh mới chọn (data URL) được tải vào thư mục của hợp đồng trước khi ghi nợ. */
export async function createDebt(dto: CreateDebtDto): Promise<ReceivableDebt> {
  let evidence_url = dto.evidence_url;
  if (evidence_url?.startsWith('data:')) {
    const { path, signedUrl } = await adminApiClient<SignedUploadUrlResponse>('/debts/evidence/upload-url', {
      method: 'POST',
      body: JSON.stringify({ agreement_id: dto.agreement_id, content_type: 'image/jpeg' }),
    });
    await putPhoto(signedUrl, evidence_url);
    evidence_url = path;
  }
  return adminApiClient<ReceivableDebt>('/debts', {
    method: 'POST',
    body: JSON.stringify({ ...dto, evidence_url }),
  });
}

/** [NV-06] Phí xử lý sẽ cộng vào khoản phạt nguội nhập tay. */
export async function fetchTrafficFineFee(): Promise<number> {
  const { processing_fee } = await adminApiClient<{ processing_fee: number }>('/debts/traffic-fine-fee');
  return processing_fee;
}

/** [NV-01] Chỉ sửa được mô tả của khoản nợ chưa thu. */
export async function updateDebt(debtId: string, dto: UpdateDebtDto): Promise<ReceivableDebt> {
  return adminApiClient<ReceivableDebt>(`/debts/${debtId}`, {
    method: 'PUT',
    body: JSON.stringify(dto),
  });
}

/** [NV-01] ADMIN hủy khoản nhập sai, bắt buộc có lý do. */
export async function cancelDebt(debtId: string, dto: CancelDebtDto): Promise<ReceivableDebt> {
  return adminApiClient<ReceivableDebt>(`/debts/${debtId}/cancel`, {
    method: 'POST',
    body: JSON.stringify(dto),
  });
}

// [FE-ADMIN-08] Quet phat nguoi tu dong: POST /debts/scan-traffic-fines (ADMIN/MANAGER)
export async function scanTrafficFines(licensePlate?: string): Promise<TrafficFineScanResult> {
  const plate = licensePlate?.trim();
  return adminApiClient<TrafficFineScanResult>('/debts/scan-traffic-fines', {
    method: 'POST',
    body: JSON.stringify(plate ? { license_plate: plate } : {}),
  });
}
