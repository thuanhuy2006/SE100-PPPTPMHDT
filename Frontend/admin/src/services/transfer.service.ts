import { adminApiClient } from './api-client';
import type {
  TransferOrder,
  BranchAlertItem,
  CreateTransferOrderDto,
  UpdateTransferOrderDto,
  DispatchTransferOrderDto,
  ReceiveTransferOrderDto,
  StandardActionResponse,
} from '@shared/types';

/**
 * [FE-ADMIN-04] Backend trả lỗi 409 bằng tiếng Anh; đổi sang thông báo tiếng Việt dễ hiểu
 * cho trường hợp vượt sức chứa trạm đích (max_capacity) hoặc làm hụt suất đặt trước trạm nguồn.
 */
export function translateTransferError(err: unknown): Error {
  const msg = err instanceof Error ? err.message : String(err);
  let m = msg.match(
    /Destination branch cannot accept (\d+) vehicle\(s\): only (-?\d+) parking slot\(s\) remaining \((\d+)\/(\d+)\)/,
  );
  if (m) {
    return new Error(
      `Trạm đích không đủ chỗ đỗ: cần ${m[1]} chỗ nhưng chỉ còn ${Math.max(0, Number(m[2]))} chỗ trống (đang có ${m[3]}/${m[4]} xe, vượt sức chứa tối đa). Hãy bớt xe hoặc chọn trạm đích khác.`,
    );
  }
  m = msg.match(/Destination branch is full \((\d+)\/(\d+)\): cannot approve transfer of (\d+)/);
  if (m) {
    return new Error(
      `Trạm đích đã đầy (${m[1]}/${m[2]} xe), không thể duyệt lệnh chuyển ${m[3]} xe. Hãy sửa lệnh bớt xe hoặc giải phóng chỗ ở trạm đích trước.`,
    );
  }
  m = msg.match(/Cannot transfer (\d+) vehicle\(s\) of model .* only (-?\d+) unreserved slot/);
  if (m) {
    return new Error(
      `Không thể rút ${m[1]} xe của dòng xe này khỏi trạm nguồn: chỉ còn ${Math.max(0, Number(m[2]))} xe chưa giữ cho các đơn đặt trước sắp tới, chuyển đi sẽ làm hụt suất đặt trước.`,
    );
  }
  if (/Only PENDING orders can be modified/.test(msg)) {
    return new Error('Chỉ sửa được lệnh điều chuyển đang ở trạng thái Chờ duyệt.');
  }
  return err instanceof Error ? err : new Error(msg);
}

async function withTransferErrors<T>(request: Promise<T>): Promise<T> {
  try {
    return await request;
  } catch (err) {
    throw translateTransferError(err);
  }
}

export async function fetchTransferOrders(branchId?: string, status?: string): Promise<TransferOrder[]> {
  const params = new URLSearchParams();
  if (branchId) params.set('branchId', branchId);
  if (status) params.set('status', status);
  const qs = params.toString();
  return adminApiClient<TransferOrder[]>(`/transfer-orders${qs ? `?${qs}` : ''}`);
}

export async function fetchTransferOrderById(orderId: string): Promise<TransferOrder> {
  return adminApiClient<TransferOrder>(`/transfer-orders/${orderId}`);
}

export async function fetchTransferAlerts(): Promise<BranchAlertItem[]> {
  return adminApiClient<BranchAlertItem[]>('/transfer-orders/alerts');
}

export async function createTransferOrder(dto: CreateTransferOrderDto): Promise<TransferOrder> {
  return withTransferErrors(
    adminApiClient<TransferOrder>('/transfer-orders', {
      method: 'POST',
      body: JSON.stringify(dto),
    }),
  );
}

/**
 * [FE-ADMIN-04] Sửa thông tin xe tải, tài xế, thời gian, ghi chú khi lệnh còn PENDING (PUT /transfer-orders/:id).
 */
export async function updateTransferOrder(
  orderId: string,
  dto: UpdateTransferOrderDto,
): Promise<TransferOrder> {
  return withTransferErrors(
    adminApiClient<TransferOrder>(`/transfer-orders/${orderId}`, {
      method: 'PUT',
      body: JSON.stringify(dto),
    }),
  );
}

export async function approveTransferOrder(orderId: string): Promise<StandardActionResponse> {
  return withTransferErrors(
    adminApiClient<StandardActionResponse>(`/transfer-orders/${orderId}/approve`, {
      method: 'PUT',
    }),
  );
}

export async function dispatchTransferOrder(
  orderId: string,
  dto: DispatchTransferOrderDto,
): Promise<StandardActionResponse> {
  return adminApiClient<StandardActionResponse>(`/transfer-orders/${orderId}/dispatch`, {
    method: 'PUT',
    body: JSON.stringify(dto),
  });
}

export async function receiveTransferOrder(
  orderId: string,
  dto: ReceiveTransferOrderDto,
): Promise<StandardActionResponse> {
  return adminApiClient<StandardActionResponse>(`/transfer-orders/${orderId}/receive`, {
    method: 'PUT',
    body: JSON.stringify(dto),
  });
}

export async function cancelTransferOrder(orderId: string): Promise<StandardActionResponse> {
  return adminApiClient<StandardActionResponse>(`/transfer-orders/${orderId}/cancel`, {
    method: 'PUT',
  });
}
