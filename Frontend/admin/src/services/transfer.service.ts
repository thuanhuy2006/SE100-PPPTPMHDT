import { adminApiClient } from './api-client';
import { IS_DEMO_MODE, loadDemoDb, saveDemoDb, hydrateTransfer, makeDemoId } from './demo-store';
import type {
  TransferOrder,
  BranchAlertItem,
  CreateTransferOrderDto,
  DispatchTransferOrderDto,
  ReceiveTransferOrderDto,
  StandardActionResponse,
} from '@shared/types';

export async function fetchTransferOrders(branchId?: string, status?: string): Promise<TransferOrder[]> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    return db.transfers
      .filter((tr) => {
        if (branchId && tr.from_branch_id !== branchId && tr.to_branch_id !== branchId) return false;
        if (status && tr.status !== status) return false;
        return true;
      })
      .map((tr) => hydrateTransfer(db, tr));
  }

  const params = new URLSearchParams();
  if (branchId) params.set('branchId', branchId);
  if (status) params.set('status', status);
  const qs = params.toString();
  return adminApiClient<TransferOrder[]>(`/transfer-orders${qs ? `?${qs}` : ''}`);
}

export async function fetchTransferOrderById(orderId: string): Promise<TransferOrder> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    const tr = db.transfers.find((item) => item.transfer_order_id === orderId);
    if (!tr) throw new Error('Không tìm thấy lệnh điều chuyển');
    return hydrateTransfer(db, tr);
  }
  return adminApiClient<TransferOrder>(`/transfer-orders/${orderId}`);
}

export async function fetchTransferAlerts(): Promise<BranchAlertItem[]> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    const alerts: BranchAlertItem[] = [];
    for (const branch of db.branches) {
      const parked = db.vehicles.filter(
        (v) =>
          v.current_branch_id === branch.branch_id &&
          ['AVAILABLE', 'RESERVED', 'MAINTENANCE', 'CLEANING'].includes(v.status),
      );
      const rate = branch.max_capacity > 0 ? Math.round((parked.length / branch.max_capacity) * 100) : 0;
      if (rate >= (branch.target_capacity_rate || 85)) {
        alerts.push({
          branch_id: branch.branch_id,
          branch_name: branch.branch_name,
          alert_type: 'NEAR_FULL',
          message: `Bãi đỗ đạt ${rate}% sức chứa (${parked.length}/${branch.max_capacity} xe)`,
          current_count: parked.length,
          max_capacity: branch.max_capacity,
          occupancy_rate: rate,
        });
      }
      const availCount = parked.filter((v) => v.status === 'AVAILABLE').length;
      if (availCount <= 2) {
        alerts.push({
          branch_id: branch.branch_id,
          branch_name: branch.branch_name,
          alert_type: 'MODEL_SHORTAGE',
          message: `Số xe sẵn sàng tại trạm thấp (còn ${availCount} xe sẵn sàng)`,
          remaining_slots: availCount,
        });
      }
    }
    return alerts;
  }
  return adminApiClient<BranchAlertItem[]>('/transfer-orders/alerts');
}

export async function createTransferOrder(dto: CreateTransferOrderDto): Promise<TransferOrder> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    if (dto.from_branch_id === dto.to_branch_id) {
      throw new Error('Trạm nguồn và trạm đích không được trùng nhau');
    }
    const targetBranch = db.branches.find((b) => b.branch_id === dto.to_branch_id);
    if (!targetBranch) throw new Error('Không tìm thấy trạm đích');

    const parkedAtTarget = db.vehicles.filter(
      (v) =>
        v.current_branch_id === dto.to_branch_id &&
        ['AVAILABLE', 'RESERVED', 'MAINTENANCE', 'CLEANING'].includes(v.status),
    ).length;

    if (parkedAtTarget + dto.vehicle_ids.length > targetBranch.max_capacity) {
      throw new Error(
        `Vượt sức chứa tối đa của ${targetBranch.branch_name} (${parkedAtTarget}/${targetBranch.max_capacity})`,
      );
    }

    const orderId = makeDemoId('tr');
    const created: TransferOrder = {
      transfer_order_id: orderId,
      from_branch_id: dto.from_branch_id,
      to_branch_id: dto.to_branch_id,
      created_by: 's0000000-0000-0000-0000-000000000001',
      truck_license_plate: dto.truck_license_plate,
      driver_name: dto.driver_name,
      driver_phone: dto.driver_phone,
      expected_departure_at: dto.expected_departure_at,
      expected_arrival_at: dto.expected_arrival_at,
      status: 'PENDING',
      note: dto.note,
      created_at: new Date().toISOString(),
      items: dto.vehicle_ids.map((vid) => ({
        transfer_item_id: makeDemoId('ti'),
        transfer_order_id: orderId,
        vehicle_id: vid,
        status: 'PLANNED',
      })),
    };
    db.transfers.unshift(created);
    saveDemoDb(db);
    return hydrateTransfer(db, created);
  }

  return adminApiClient<TransferOrder>('/transfer-orders', {
    method: 'POST',
    body: JSON.stringify(dto),
  });
}

export async function approveTransferOrder(orderId: string): Promise<StandardActionResponse> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    const tr = db.transfers.find((item) => item.transfer_order_id === orderId);
    if (!tr) throw new Error('Không tìm thấy lệnh điều chuyển');

    // [TRANSFER-02] Hard-check target branch capacity before approving
    const targetBranch = db.branches.find((b) => b.branch_id === tr.to_branch_id);
    if (targetBranch) {
      const parkedAtTarget = db.vehicles.filter(
        (v) =>
          v.current_branch_id === tr.to_branch_id &&
          ['AVAILABLE', 'RESERVED', 'MAINTENANCE', 'CLEANING'].includes(v.status),
      ).length;
      const incomingCount = (tr.items || []).filter((i) => i.status !== 'CANCELLED').length;
      if (parkedAtTarget + incomingCount > targetBranch.max_capacity) {
        throw new Error(
          `Không thể duyệt: ${targetBranch.branch_name} chỉ còn ${Math.max(0, targetBranch.max_capacity - parkedAtTarget)} chỗ trống, không đủ nhận ${incomingCount} xe.`,
        );
      }
    }

    tr.status = 'APPROVED';
    tr.approved_at = new Date().toISOString();
    tr.approved_by = 's0000000-0000-0000-0000-000000000000';
    saveDemoDb(db);
    return { success: true, message: 'Đã phê duyệt lệnh điều chuyển' };
  }

  return adminApiClient<StandardActionResponse>(`/transfer-orders/${orderId}/approve`, {
    method: 'PUT',
  });
}

export async function dispatchTransferOrder(
  orderId: string,
  dto: DispatchTransferOrderDto,
): Promise<StandardActionResponse> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    const tr = db.transfers.find((item) => item.transfer_order_id === orderId);
    if (!tr) throw new Error('Không tìm thấy lệnh điều chuyển');
    const nowIso = new Date().toISOString();

    for (const dItem of dto.items) {
      const v = db.vehicles.find((veh) => veh.vehicle_id === dItem.vehicle_id);
      if (v && dItem.odometer_at_dispatch < v.odometer) {
        throw new Error(
          `ODO xuất bến của xe ${v.license_plate} (${dItem.odometer_at_dispatch} km) không được nhỏ hơn ODO hiện tại (${v.odometer} km).`,
        );
      }
    }

    for (const dItem of dto.items) {
      const item = (tr.items || []).find((i) => i.vehicle_id === dItem.vehicle_id);
      if (item) {
        item.odometer_at_dispatch = dItem.odometer_at_dispatch;
        item.status = 'DISPATCHED';
        item.dispatched_at = nowIso;
      }
      const v = db.vehicles.find((veh) => veh.vehicle_id === dItem.vehicle_id);
      if (v) {
        v.status = 'IN_TRANSIT';
        v.odometer = dItem.odometer_at_dispatch;
      }
    }
    tr.status = 'IN_TRANSIT';
    saveDemoDb(db);
    return { success: true, message: 'Đã xuất bến điều chuyển xe' };
  }

  return adminApiClient<StandardActionResponse>(`/transfer-orders/${orderId}/dispatch`, {
    method: 'PUT',
    body: JSON.stringify(dto),
  });
}

export async function receiveTransferOrder(
  orderId: string,
  dto: ReceiveTransferOrderDto,
): Promise<StandardActionResponse> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    const tr = db.transfers.find((item) => item.transfer_order_id === orderId);
    if (!tr) throw new Error('Không tìm thấy lệnh điều chuyển');
    const nowIso = new Date().toISOString();

    for (const rItem of dto.items) {
      const item = (tr.items || []).find((i) => i.vehicle_id === rItem.vehicle_id);
      const v = db.vehicles.find((veh) => veh.vehicle_id === rItem.vehicle_id);
      const minOdo = item?.odometer_at_dispatch ?? v?.odometer ?? 0;
      if (rItem.odometer_at_receipt < minOdo) {
        throw new Error(
          `ODO nhập bến của xe ${v?.license_plate || rItem.vehicle_id.slice(0, 6)} (${rItem.odometer_at_receipt} km) không được nhỏ hơn ODO xuất bến (${minOdo} km).`,
        );
      }
    }

    for (const rItem of dto.items) {
      const item = (tr.items || []).find((i) => i.vehicle_id === rItem.vehicle_id);
      if (item) {
        item.odometer_at_receipt = rItem.odometer_at_receipt;
        item.status = rItem.is_damaged ? 'DAMAGED' : 'RECEIVED';
        item.condition_note = rItem.condition_note;
        item.received_at = nowIso;
      }
      const v = db.vehicles.find((veh) => veh.vehicle_id === rItem.vehicle_id);
      if (v) {
        v.current_branch_id = tr.to_branch_id;
        v.odometer = rItem.odometer_at_receipt;
        v.status = rItem.is_damaged ? 'MAINTENANCE' : 'AVAILABLE';
      }
    }
    tr.status = 'COMPLETED';
    tr.completed_at = nowIso;
    saveDemoDb(db);
    return { success: true, message: 'Đã nhập bến hoàn tất điều chuyển' };
  }

  return adminApiClient<StandardActionResponse>(`/transfer-orders/${orderId}/receive`, {
    method: 'PUT',
    body: JSON.stringify(dto),
  });
}

export async function cancelTransferOrder(orderId: string): Promise<StandardActionResponse> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    const tr = db.transfers.find((item) => item.transfer_order_id === orderId);
    if (!tr) throw new Error('Không tìm thấy lệnh điều chuyển');
    tr.status = 'CANCELLED';
    for (const item of tr.items || []) {
      item.status = 'CANCELLED';
      const v = db.vehicles.find((veh) => veh.vehicle_id === item.vehicle_id);
      if (v && v.status === 'IN_TRANSIT') v.status = 'AVAILABLE';
    }
    saveDemoDb(db);
    return { success: true, message: 'Đã hủy lệnh điều chuyển' };
  }

  return adminApiClient<StandardActionResponse>(`/transfer-orders/${orderId}/cancel`, {
    method: 'PUT',
  });
}
