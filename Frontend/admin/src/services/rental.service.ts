import { adminApiClient } from './api-client';
import { IS_DEMO_MODE, loadDemoDb, saveDemoDb, hydrateAgreement, makeDemoId } from './demo-store';
import type {
  RentalAgreement,
  AssignVehicleDto,
  CancelBookingDto,
  CancelReason,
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

/** PUT /rental-agreements/:id/cancel. @shared/types chưa có kiểu này; chế độ demo không tính tiền. */
export type CancelAgreementResponse = StandardActionResponse & {
  /** Có thể khác lý do đã gửi: khách hủy sau giờ hẹn nhận xe được ghi là NO_SHOW */
  cancel_reason?: CancelReason;
  refund_amount?: number;
  forfeited_amount?: number;
};

export async function cancelRentalAgreement(
  agreementId: string,
  dto: CancelBookingDto,
): Promise<CancelAgreementResponse> {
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

  return adminApiClient<CancelAgreementResponse>(`/rental-agreements/${agreementId}/cancel`, {
    method: 'PUT',
    body: JSON.stringify(dto),
  });
}

export async function confirmAgreementDeposit(
  agreementId: string,
  paymentMethod: Exclude<PaymentMethod, 'VNPAY'>,
  amount?: number,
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
      payment_method: paymentMethod,
      amount: ag.deposit_amount,
      status: 'SUCCESS',
      created_at: new Date().toISOString(),
    });
    saveDemoDb(db);
    return { success: true, message: 'Đã xác nhận tiền cọc 30%' };
  }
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
  return { success: true, message: 'Đã xác nhận tiền cọc 30%' };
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
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    const ag = db.agreements.find((a) => a.agreement_id === params.agreement_id);
    if (!ag) throw new Error('Không tìm thấy hợp đồng');
    const amount = Math.max(0, Number(params.amount) || 0);
    if (amount <= 0) throw new Error('Số tiền thanh toán phải lớn hơn 0');
    const tx = {
      transaction_id: makeDemoId('tx'),
      agreement_id: ag.agreement_id,
      branch_id: ag.pickup_branch_id,
      transaction_type: params.transaction_type,
      payment_method: params.payment_method,
      amount,
      status: 'SUCCESS' as const,
      created_at: new Date().toISOString(),
    };
    db.transactions.unshift(tx);
    if (params.transaction_type === 'DEPOSIT') {
      ag.status = 'CONFIRMED';
      ag.payment_status = 'DEPOSITED';
    } else if (params.transaction_type === 'RENTAL_PAYMENT') {
      if (amount > Number(ag.remaining_amount)) {
        throw new Error('Số tiền vượt quá số còn lại của hợp đồng');
      }
      ag.remaining_amount = Number(ag.remaining_amount) - amount;
      ag.payment_status = ag.remaining_amount <= 0 ? 'FULLY_PAID' : 'DEPOSITED';
    }
    saveDemoDb(db);
    return { ...tx, paymentUrl: null };
  }
  return adminApiClient<PaymentResponse>('/payments', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

/**
 * [FE-ADMIN-02] Tao hop dong Walk-in tai quay qua POST /rental-agreements/booking.
 * immediate_checkout = true: khong coc, hop dong CONFIRMED, thu 100% truoc khi giao xe.
 * immediate_checkout = false: giu cho, thu coc 30%.
 */
export async function createWalkInBooking(dto: CreateBookingDto): Promise<BookingResponse> {
  if (IS_DEMO_MODE) {
    const item = dto.items[0];
    const days = Math.max(
      1,
      Math.ceil(
        (new Date(dto.expected_return_at).getTime() - new Date(dto.expected_pickup_at).getTime()) / 86_400_000,
      ),
    );
    const ag = await createWalkInDemoAgreement({
      customer_id: dto.customer_id,
      pickup_branch_id: dto.pickup_branch_id,
      model_id: item.model_id,
      vehicle_id: item.vehicle_id,
      rental_days: days,
    });
    const db = loadDemoDb();
    const stored = db.agreements.find((a) => a.agreement_id === ag.agreement_id);
    if (stored) {
      stored.return_branch_id = dto.return_branch_id;
      stored.expected_pickup_at = dto.expected_pickup_at;
      stored.expected_return_at = dto.expected_return_at;
      stored.note = dto.note || stored.note;
      if (dto.immediate_checkout) {
        stored.deposit_amount = 0;
        stored.remaining_amount = stored.total_rental_amount;
        stored.payment_status = 'UNPAID';
        stored.status = 'CONFIRMED';
      } else {
        stored.payment_status = 'UNPAID';
        stored.status = 'PENDING_DEPOSIT';
      }
      saveDemoDb(db);
    }
    return {
      message: 'Đã tạo hợp đồng tại quầy',
      agreement_id: ag.agreement_id,
      rental_channel: 'WALK_IN',
      total_rental_amount: stored?.total_rental_amount ?? ag.total_rental_amount,
      deposit_amount: stored?.deposit_amount ?? ag.deposit_amount,
      remaining_amount: stored?.remaining_amount ?? ag.remaining_amount,
      booking_expires_at: null,
    };
  }
  return adminApiClient<BookingResponse>('/rental-agreements/booking', {
    method: 'POST',
    body: JSON.stringify({ ...dto, rental_channel: 'WALK_IN' }),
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
  if (!IS_DEMO_MODE) {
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
  if (!IS_DEMO_MODE) {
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
  const db = loadDemoDb();
  const ag = db.agreements.find((a) => a.agreement_id === agreementId);
  if (!ag) throw new Error('Không tìm thấy hợp đồng');
  ag.note = `[QUÁ HẠN] ${ag.note || 'Khách quá giờ trả đã hẹn chưa liên hệ gia hạn'}`;
  saveDemoDb(db);
  return { success: true, message: 'Đã đặt cờ Quá hạn & gửi cảnh báo Quản lý chi nhánh' };
}
