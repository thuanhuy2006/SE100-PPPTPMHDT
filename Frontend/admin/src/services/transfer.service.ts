/**
 * ============================================================================
 * TRANSFER ORDERS SERVICE (FLEET BALANCING)
 * ============================================================================
 * Connects to NestJS Transfer Orders Controller (/api/v1/transfer-orders).
 * Manages logistics between branches, capacity guard checks, and dispatch/receipt ODO.
 * ============================================================================
 */

import { adminApiClient } from './api-client';
import type {
  TransferOrder,
  BranchAlertItem,
  CreateTransferOrderDto,
  StandardActionResponse,
} from '@shared/types';

/**
 * Lấy danh sách lệnh điều chuyển xe giữa các chi nhánh
 */
export async function fetchTransferOrders(branchId?: string, status?: string): Promise<TransferOrder[]> {
  const params = new URLSearchParams();
  if (branchId) params.set('branchId', branchId);
  if (status) params.set('status', status);
  const qs = params.toString();
  return adminApiClient<TransferOrder[]>(`/transfer-orders${qs ? `?${qs}` : ''}`);
}

/**
 * Lấy danh sách cảnh báo thừa/thiếu xe tại các trạm
 */
export async function fetchTransferAlerts(): Promise<BranchAlertItem[]> {
  return adminApiClient<BranchAlertItem[]>('/transfer-orders/alerts');
}

/**
 * Khởi tạo lệnh điều chuyển xe mới
 */
export async function createTransferOrder(dto: CreateTransferOrderDto): Promise<TransferOrder> {
  return adminApiClient<TransferOrder>('/transfer-orders', {
    method: 'POST',
    body: JSON.stringify(dto),
  });
}

/**
 * Quản lý trạm đích phê duyệt tiếp nhận lệnh điều chuyển
 */
export async function approveTransferOrder(orderId: string): Promise<StandardActionResponse> {
  return adminApiClient<StandardActionResponse>(`/transfer-orders/${orderId}/approve`, {
    method: 'POST',
  });
}

