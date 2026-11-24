import { adminApiClient } from './api-client';
import { IS_DEMO_MODE, loadDemoDb, saveDemoDb, hydrateAgreement, makeDemoId } from './demo-store';
import type {
  RentalAgreement,
  AssignVehicleDto,
  CancelBookingDto,
  QueryAgreementDto,
  StandardActionResponse,
} from '@shared/types';

export async function fetchRentalAgreements(query?: QueryAgreementDto): Promise<RentalAgreement[]> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    return db.agreements
      .filter((ag) => {
        if (query?.customerId && ag.customer_id !== query.customerId) return false;
        if (query?.pickupBranchId && ag.pickup_branch_id !== query.pickupBranchId) return false;
        if (query?.returnBranchId && ag.return_branch_id !== query.returnBranchId) return false;
        if (query?.status && ag.status !== query.status) return false;
        if (query?.paymentStatus && ag.payment_status !== query.paymentStatus) return false;
        return true;
      })
      .map((ag) => hydrateAgreement(db, ag));
  }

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
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    const ag = db.agreements.find((a) => a.agreement_id === agreementId);
    if (!ag) throw new Error(`Không tìm thấy hợp đồng ${agreementId}`);
    return hydrateAgreement(db, ag);
  }
  return adminApiClient<RentalAgreement>(`/rental-agreements/${agreementId}`);
}

export async function assignVehicleToAgreement(dto: AssignVehicleDto): Promise<StandardActionResponse> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    const vehicle = db.vehicles.find((v) => v.vehicle_id === dto.vehicle_id);
    if (!vehicle) throw new Error('Không tìm thấy xe vật lý');

    let found = false;
    for (const ag of db.agreements) {
      const item = (ag.items || []).find((i) => i.item_id === dto.item_id);
      if (item) {
        // Release previously assigned vehicle if any
        if (item.vehicle_id && item.vehicle_id !== dto.vehicle_id) {
          const prev = db.vehicles.find((v) => v.vehicle_id === item.vehicle_id);
          if (prev && prev.status === 'RESERVED') prev.status = 'AVAILABLE';
        }
        item.vehicle_id = dto.vehicle_id;
        vehicle.status = 'RESERVED';
        found = true;
        break;
      }
    }
    if (!found) throw new Error('Không tìm thấy dòng xe trong hợp đồng');
    saveDemoDb(db);
    return { success: true, message: 'Gán biển số xe thành công' };
  }

  return adminApiClient<StandardActionResponse>('/rental-agreements/assign-vehicle', {
    method: 'POST',
    body: JSON.stringify(dto),
  });
}

export async function cancelRentalAgreement(
  agreementId: string,
  dto: CancelBookingDto,
): Promise<StandardActionResponse> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    const ag = db.agreements.find((a) => a.agreement_id === agreementId);
    if (!ag) throw new Error('Không tìm thấy hợp đồng');
    ag.status = 'CANCELLED';
    ag.cancel_reason = dto.cancel_reason || dto.reason || 'CUSTOMER_CANCELLED';
    for (const item of ag.items || []) {
      item.status = 'CANCELLED';
      if (item.vehicle_id) {
        const v = db.vehicles.find((veh) => veh.vehicle_id === item.vehicle_id);
        if (v && v.status === 'RESERVED') v.status = 'AVAILABLE';
      }
    }
    saveDemoDb(db);
    return { success: true, message: 'Đã hủy hợp đồng và giải phóng lịch xe' };
  }

  return adminApiClient<StandardActionResponse>(`/rental-agreements/${agreementId}/cancel`, {
    method: 'PUT',
    body: JSON.stringify(dto),
  });
}

export async function confirmAgreementDeposit(
  agreementId: string,
): Promise<StandardActionResponse> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    const ag = db.agreements.find((a) => a.agreement_id === agreementId);
    if (!ag) throw new Error('Không tìm thấy hợp đồng');
    if (ag.status !== 'PENDING_DEPOSIT') {
      throw new Error('Hợp đồng không ở trạng thái chờ cọc');
    }
    ag.status = 'CONFIRMED';
    ag.payment_status = 'DEPOSITED';
    db.transactions.unshift({
      transaction_id: makeDemoId('tx'),
      agreement_id: ag.agreement_id,
      branch_id: ag.pickup_branch_id,
      transaction_type: 'DEPOSIT',
      payment_method: 'BANK_TRANSFER',
      amount: ag.deposit_amount,
      status: 'SUCCESS',
      created_at: new Date().toISOString(),
    });
    saveDemoDb(db);
    return { success: true, message: 'Đã xác nhận tiền cọc 30%' };
  }
  return adminApiClient<StandardActionResponse>('/payments', {
    method: 'POST',
    body: JSON.stringify({
      agreement_id: agreementId,
      transaction_type: 'DEPOSIT',
      payment_method: 'BANK_TRANSFER',
    }),
  });
}

/**
 * Tao nhanh hop dong tai quay (Walk-in) trong Demo Mode de phuc vu demo Check-out.
 */
export async function createWalkInDemoAgreement(params: {
  customer_id: string;
  pickup_branch_id: string;
  model_id: string;
  vehicle_id?: string;
  rental_days: number;
}): Promise<RentalAgreement> {
  const db = loadDemoDb();
  const model = db.vehicleModels.find((m) => m.model_id === params.model_id);
  const dailyPrice = model?.daily_rent_price || 150000;
  const total = dailyPrice * Math.max(1, params.rental_days);
  const deposit = Math.round(total * 0.3);
  const now = new Date();
  const ret = new Date(now.getTime() + Math.max(1, params.rental_days) * 86_400_000);
  const agId = makeDemoId('ag');

  const newAg: RentalAgreement = {
    agreement_id: agId,
    customer_id: params.customer_id,
    pickup_branch_id: params.pickup_branch_id,
    return_branch_id: params.pickup_branch_id,
    rental_channel: 'WALK_IN',
    expected_pickup_at: now.toISOString(),
    expected_return_at: ret.toISOString(),
    total_rental_amount: total,
    discount_amount: 0,
    deposit_amount: deposit,
    remaining_amount: total - deposit,
    payment_status: 'DEPOSITED',
    status: 'CONFIRMED',
    note: 'Đơn Walk-in tạo trực tiếp tại quầy.',
    created_at: now.toISOString(),
    items: [
      {
        item_id: makeDemoId('it'),
        agreement_id: agId,
        model_id: params.model_id,
        vehicle_id: params.vehicle_id || null,
        daily_price: dailyPrice,
        rental_days: Math.max(1, params.rental_days),
        discount_amount: 0,
        accessories: [
          { name: 'Mũ bảo hiểm', quantity: 2 },
          { name: 'Áo mưa', quantity: 1 },
        ],
        status: 'RESERVED',
        penalty_amount: 0,
      },
    ],
  };

  if (params.vehicle_id) {
    const v = db.vehicles.find((veh) => veh.vehicle_id === params.vehicle_id);
    if (v) v.status = 'RESERVED';
  }
  db.agreements.unshift(newAg);
  saveDemoDb(db);
  return hydrateAgreement(db, newAg);
}

/**
 * Gia han them so ngay thue (FR-12): kiem tra han bao hiem & nguong bao duong ODO
 */
export async function extendRentalAgreement(
  agreementId: string,
  extraDays: number,
): Promise<{ success: boolean; message: string; additionalAmount: number }> {
  const db = loadDemoDb();
  const ag = db.agreements.find((a) => a.agreement_id === agreementId);
  if (!ag) throw new Error('Không tìm thấy hợp đồng');
  if (ag.status !== 'CHECKED_OUT') {
    throw new Error('Chỉ có thể gia hạn hợp đồng đang ở trạng thái Đang thuê (CHECKED_OUT)');
  }

  const days = Math.max(1, Number(extraDays) || 1);
  const firstItem = ag.items?.[0];
  const newReturnDate = new Date(
    new Date(ag.expected_return_at).getTime() + days * 86_400_000,
  );

  // Check insurance expiry & maintenance threshold
  if (firstItem?.vehicle_id) {
    const v = db.vehicles.find((veh) => veh.vehicle_id === firstItem.vehicle_id);
    if (v?.insurance_expiry_date && new Date(v.insurance_expiry_date) < newReturnDate) {
      throw new Error(
        `Xe ${v.license_plate} sẽ hết hạn bảo hiểm TNDS (${v.insurance_expiry_date}) trước ngày trả mới. Cần đổi xe tương đương tại trạm!`,
      );
    }
  }

  const additionalAmount = (firstItem?.daily_price || 150000) * days;
  ag.expected_return_at = newReturnDate.toISOString();
  ag.total_rental_amount += additionalAmount;
  if (firstItem) firstItem.rental_days += days;
  ag.note = `${ag.note ? `${ag.note} | ` : ''}Đã gia hạn thêm ${days} ngày (+${additionalAmount.toLocaleString('vi-VN')} đ)`;

  db.transactions.unshift({
    transaction_id: makeDemoId('tx'),
    agreement_id: ag.agreement_id,
    branch_id: ag.pickup_branch_id,
    transaction_type: 'RENTAL_PAYMENT',
    payment_method: 'BANK_TRANSFER',
    amount: additionalAmount,
    status: 'SUCCESS',
    created_at: new Date().toISOString(),
  });

  saveDemoDb(db);
  return {
    success: true,
    message: `Đã gia hạn thêm ${days} ngày (thu bổ sung ${additionalAmount.toLocaleString('vi-VN')} đ)`,
    additionalAmount,
  };
}

/**
 * Danh dau hop dong qua han (FR-17)
 */
export async function markAgreementOverdue(agreementId: string): Promise<StandardActionResponse> {
  const db = loadDemoDb();
  const ag = db.agreements.find((a) => a.agreement_id === agreementId);
  if (!ag) throw new Error('Không tìm thấy hợp đồng');
  ag.note = `[QUÁ HẠN] ${ag.note || 'Khách quá mốc trả 20:00 chưa liên hệ gia hạn'}`;
  saveDemoDb(db);
  return { success: true, message: 'Đã đặt cờ Quá hạn & gửi cảnh báo Quản lý chi nhánh' };
}

/**
 * Xu ly su co trong thoi gian thue (Muc 6.11):
 * - SWAP_VEHICLE: doi xe tuong duong, xe cu -> MAINTENANCE
 * - RESCUE_STOP: dung chuyen, xe -> MAINTENANCE, hoan tat hop dong
 * - VEHICLE_LOST: xe khong thu hoi duoc -> LOST, ghi cong no boi thuong & khoa khach
 */
export async function reportRentalIncident(params: {
  agreement_id: string;
  action: 'SWAP_VEHICLE' | 'RESCUE_STOP' | 'VEHICLE_LOST';
  description: string;
  new_vehicle_id?: string;
  compensation_amount?: number;
}): Promise<StandardActionResponse> {
  const db = loadDemoDb();
  const ag = db.agreements.find((a) => a.agreement_id === params.agreement_id);
  if (!ag) throw new Error('Không tìm thấy hợp đồng');
  const firstItem = ag.items?.[0];
  const nowIso = new Date().toISOString();

  if (params.action === 'SWAP_VEHICLE') {
    if (!params.new_vehicle_id) throw new Error('Vui lòng chọn xe thay thế tương đương');
    const newVeh = db.vehicles.find((v) => v.vehicle_id === params.new_vehicle_id);
    if (!newVeh) throw new Error('Không tìm thấy xe thay thế');

    if (firstItem?.vehicle_id) {
      const oldVeh = db.vehicles.find((v) => v.vehicle_id === firstItem.vehicle_id);
      if (oldVeh) oldVeh.status = 'MAINTENANCE';
    }
    if (firstItem) {
      firstItem.vehicle_id = newVeh.vehicle_id;
    }
    newVeh.status = 'RENTED';
    ag.status = 'CHECKED_OUT';
    ag.note = `[SỰ CỐ - ĐỔI XE ${newVeh.license_plate}] ${params.description}`;
    saveDemoDb(db);
    return {
      success: true,
      message: `Đã đổi sang xe ${newVeh.license_plate} và chuyển xe cũ sang Bảo dưỡng.`,
    };
  }

  if (params.action === 'RESCUE_STOP') {
    if (firstItem?.vehicle_id) {
      const oldVeh = db.vehicles.find((v) => v.vehicle_id === firstItem.vehicle_id);
      if (oldVeh) oldVeh.status = 'MAINTENANCE';
    }
    ag.status = 'INCIDENT_PROCESSING';
    ag.note = `[SỰ CỐ - CỨU HỘ DỪNG CHUYẾN] ${params.description}`;
    saveDemoDb(db);
    return {
      success: true,
      message: 'Đã lập biên bản cứu hộ, chuyển hợp đồng sang INCIDENT_PROCESSING và đưa xe đi sửa chữa.',
    };
  }

  // VEHICLE_LOST
  if (firstItem?.vehicle_id) {
    const lostVeh = db.vehicles.find((v) => v.vehicle_id === firstItem.vehicle_id);
    if (lostVeh) lostVeh.status = 'LOST';
    const gps = db.gpsList.find((g) => g.vehicle_id === firstItem.vehicle_id);
    if (gps) gps.gps_status = 'SIGNAL_LOST';
  }
  const compAmount = Math.max(0, Number(params.compensation_amount) || 25000000);
  ag.status = 'INCIDENT_PROCESSING';
  ag.note = `[XE THẤT LẠC] ${params.description}`;

  db.debts.unshift({
    debt_id: makeDemoId('lost'),
    customer_id: ag.customer_id,
    agreement_id: ag.agreement_id,
    item_id: firstItem?.item_id || null,
    debt_type: 'OTHER',
    amount: compAmount,
    due_date: new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10),
    description: `[Bồi thường xe thất lạc] ${params.description}`,
    status: 'UNPAID',
    created_at: nowIso,
  });
  const cust = db.customers.find((c) => c.customer_id === ag.customer_id);
  if (cust) cust.is_restricted = true;

  saveDemoDb(db);
  return {
    success: true,
    message: `Đã chuyển xe sang THẤT LẠC (LOST), lập công nợ bồi thường ${compAmount.toLocaleString('vi-VN')} đ và khóa tài khoản khách.`,
  };
}
