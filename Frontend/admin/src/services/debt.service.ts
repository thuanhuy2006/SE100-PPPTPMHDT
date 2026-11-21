/**
 * ============================================================================
 * DEBT & RECEIVABLES SERVICE
 * ============================================================================
 * Connects to NestJS Debts Controller (/api/v1/debts).
 * Manages outstanding damage compensations, late fees, and customer restriction flags.
 * ============================================================================
 */

import { adminApiClient } from './api-client';
import type { ReceivableDebt } from '@shared/types';

/**
 * Lấy danh sách các khoản nợ phải thu phát sinh từ hợp đồng
 */
export async function fetchDebts(customerId?: string, status?: string): Promise<ReceivableDebt[]> {
  const params = new URLSearchParams();
  if (customerId) params.set('customerId', customerId);
  if (status) params.set('status', status);
  const qs = params.toString();
  return adminApiClient<ReceivableDebt[]>(`/debts${qs ? `?${qs}` : ''}`);
}

/**
 * Lấy thống kê tổng số tiền nợ chưa thanh toán và số lượng khoản nợ
 */
export async function fetchDebtSummary(): Promise<{ total_unpaid_amount: number; count: number }> {
  return adminApiClient<{ total_unpaid_amount: number; count: number }>('/debts/summary');
}

