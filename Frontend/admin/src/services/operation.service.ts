import { adminApiClient } from './api-client';
import { IS_DEMO_MODE, loadDemoDb, saveDemoDb, makeDemoId } from './demo-store';
import type {
  AgreementInspection,
  CheckoutAgreementDto,
  CheckinAgreementDto,
  CalculateSurchargeDto,
  DebtType,
  SignedUploadUrlResponse,
  SurchargeCalculationResult,
} from '@shared/types';

/**
 * [BE2-11] Backend không nhận ảnh base64 trong JSON. Với từng ảnh: xin link tải lên, đưa file vào
 * kho riêng tư `inspection-photos`, rồi trả về đường dẫn để gửi kèm biên bản.
 */
async function uploadInspectionPhotos(
  agreementId: string,
  phase: 'checkout' | 'checkin',
  itemId: string,
  photos: string[] = [],
): Promise<string[]> {
  return Promise.all(
    photos.map(async (photo, idx) => {
      const { path, signedUrl } = await adminApiClient<SignedUploadUrlResponse>(
        `/operations/inspections/${encodeURIComponent(agreementId)}/photos/upload-url`,
        {
          method: 'POST',
          body: JSON.stringify({
            phase,
            item_id: itemId,
            content_type: 'image/jpeg',
            angle: `angle-${idx + 1}`,
          }),
        },
      );
      const file = await (await fetch(photo)).blob();
      const uploaded = await fetch(signedUrl, {
        method: 'PUT',
        headers: { 'Content-Type': 'image/jpeg' },
        body: file,
      }).catch(() => null);
      if (!uploaded?.ok) {
        throw new Error('Không tải được ảnh xe lên kho lưu trữ. Kiểm tra kết nối mạng rồi thử lại.');
      }
      return path;
    }),
  );
}

export async function calculateCheckinSurcharge(
  dto: CalculateSurchargeDto,
  branchId?: string,
): Promise<SurchargeCalculationResult> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    const dailyPrice = Math.max(0, Number(dto.dailyPrice) || 0);
    const hoursLate = Math.max(0, Number(dto.hoursLate) || 0);

    let lateFee = 0;
    if (hoursLate > 2) {
      lateFee =
        hoursLate <= 6
          ? Math.round(dailyPrice * 0.5)
          : Math.round(dailyPrice * Math.ceil(hoursLate / 24));
    }

    const activePolicies = db.surchargePolicies.filter(
      (p) => p.is_active && (!p.branch_id || p.branch_id === branchId),
    );
    const rateOf = (code: string, fallback: number) =>
      activePolicies.find((p) => p.policy_code === code)?.amount ?? fallback;

    const missingHelmets = Math.max(0, Number(dto.missingHelmets) || 0);
    const missingRaincoats = Math.max(0, Number(dto.missingRaincoats) || 0);
    const missingPhoneHolders = Math.max(0, Number(dto.missingPhoneHolders) || 0);

    const helmetFee = missingHelmets * rateOf('HELMET_LOST', 150000);
    const raincoatFee = missingRaincoats * rateOf('RAINCOAT_LOST', 50000);
    const phoneHolderFee = missingPhoneHolders * rateOf('PHONE_HOLDER_LOST', 100000);
    const accessoryFee = helmetFee + raincoatFee + phoneHolderFee;
    const cleaningFee = dto.isHeavyDirt ? rateOf('HEAVY_DIRT_CLEANING', 70000) : 0;
    const damageFee = dto.hasNewDamage ? Math.max(0, Number(dto.garageRepairQuoteAmount) || 0) : 0;

    return {
      lateFee,
      damageFee,
      accessoryFee,
      cleaningFee,
      totalSurcharge: lateFee + damageFee + accessoryFee + cleaningFee,
      breakdown: {
        lateHours: Math.round(hoursLate * 10) / 10,
        lateFee,
        damageFee,
        missingHelmets,
        helmetFee,
        missingRaincoats,
        raincoatFee,
        missingPhoneHolders,
        phoneHolderFee,
        cleaningFee,
      },
    };
  }

  const qs = branchId ? `?branchId=${branchId}` : '';
  return adminApiClient<SurchargeCalculationResult>(`/operations/calculate-surcharge${qs}`, {
    method: 'POST',
    body: JSON.stringify(dto),
  });
}

export async function checkoutRentalAgreement(dto: CheckoutAgreementDto): Promise<any> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    const ag = db.agreements.find((a) => a.agreement_id === dto.agreement_id);
    if (!ag) throw new Error('Không tìm thấy hợp đồng');
    if (ag.status !== 'CONFIRMED') {
      throw new Error('Hợp đồng phải ở trạng thái CONFIRMED (Đã cọc) mới có thể bàn giao');
    }

    const cust = db.customers.find((c) => c.customer_id === ag.customer_id);
    if (cust?.is_restricted) {
      throw new Error('Khách hàng đang bị khóa quyền thuê xe do còn công nợ chưa thanh toán');
    }

    const nowIso = new Date().toISOString();
    for (const item of dto.items) {
      const dbItem = (ag.items || []).find((i) => i.item_id === item.item_id);
      if (!dbItem) throw new Error('Không tìm thấy dòng xe trong hợp đồng');

      const vehicleId = item.vehicle_id ?? dbItem.vehicle_id;
      if (!vehicleId) {
        throw new Error('Chưa gán biển số xe vật lý cho hợp đồng này');
      }

      const vehicle = db.vehicles.find((v) => v.vehicle_id === vehicleId);
      if (!vehicle) throw new Error('Không tìm thấy xe vật lý');
      if (item.checkout_odometer < vehicle.odometer) {
        throw new Error(
          `ODO bàn giao (${item.checkout_odometer}) không được nhỏ hơn ODO hiện tại của xe (${vehicle.odometer})`,
        );
      }

      dbItem.vehicle_id = vehicleId;
      dbItem.checkout_odometer = item.checkout_odometer;
      dbItem.checkout_condition = item.checkout_condition || null;
      dbItem.checkout_photos = item.checkout_photos || [];
      dbItem.accessories = item.accessories || dbItem.accessories;
      dbItem.actual_pickup_at = nowIso;
      dbItem.status = 'CHECKED_OUT';

      vehicle.status = 'RENTED';
      vehicle.odometer = item.checkout_odometer;
    }

    ag.checkout_customer_signature = dto.customer_signature || null;
    ag.checkout_staff_signature = dto.staff_signature || null;
    ag.status = 'CHECKED_OUT';
    saveDemoDb(db);
    return {
      success: true,
      message: 'Bàn giao xe (Check-out) thành công',
      agreement_id: ag.agreement_id,
      agreement: ag,
    };
  }

  const items = await Promise.all(
    dto.items.map(async (item) => ({
      ...item,
      checkout_photos: await uploadInspectionPhotos(
        dto.agreement_id,
        'checkout',
        item.item_id,
        item.checkout_photos,
      ),
    })),
  );
  return adminApiClient('/operations/checkout', {
    method: 'POST',
    body: JSON.stringify({ ...dto, items }),
  });
}

export async function checkinRentalAgreement(dto: CheckinAgreementDto): Promise<any> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    const ag = db.agreements.find((a) => a.agreement_id === dto.agreement_id);
    if (!ag) throw new Error('Không tìm thấy hợp đồng');
    if (!['CHECKED_OUT', 'INCIDENT_PROCESSING'].includes(ag.status)) {
      throw new Error('Hợp đồng phải ở trạng thái CHECKED_OUT mới có thể tiếp nhận trả xe');
    }

    const nowIso = new Date().toISOString();
    const hoursLate = Math.max(
      0,
      (Date.now() - new Date(ag.expected_return_at).getTime()) / 3_600_000,
    );
    let totalPenalty = 0;

    for (const item of dto.items) {
      const dbItem = (ag.items || []).find((i) => i.item_id === item.item_id);
      if (!dbItem) throw new Error('Không tìm thấy dòng xe trong hợp đồng');

      const checkoutOdo = dbItem.checkout_odometer || 0;
      if (item.checkin_odometer < checkoutOdo) {
        throw new Error(
          `ODO trả xe (${item.checkin_odometer}) không được nhỏ hơn ODO lúc nhận (${checkoutOdo})`,
        );
      }

      // Giống backend: phí trễ tính theo từng xe, mỗi loại phí thành một công nợ riêng
      const { lateFee } = await calculateCheckinSurcharge({
        dailyPrice: Number(dbItem.daily_price) || 0,
        hoursLate,
      });
      const damageFee = Math.max(0, Number(item.damage_penalty) || 0);
      const accessoryFee = Math.max(0, Number(item.accessory_fee) || 0);
      const cleaningFee = Math.max(0, Number(item.cleaning_fee) || 0);
      const penalty = lateFee + damageFee + accessoryFee + cleaningFee;
      totalPenalty += penalty;

      dbItem.checkin_odometer = item.checkin_odometer;
      dbItem.checkin_condition = item.checkin_condition || null;
      dbItem.checkin_photos = item.checkin_photos || [];
      dbItem.actual_return_at = nowIso;
      dbItem.penalty_amount = penalty;
      dbItem.status = 'CHECKED_IN';

      if (dbItem.vehicle_id) {
        const vehicle = db.vehicles.find((v) => v.vehicle_id === dbItem.vehicle_id);
        if (vehicle) {
          vehicle.current_branch_id = ag.return_branch_id;
          // Only route physically damaged vehicles to MAINTENANCE; late return or lost helmet goes to CLEANING
          vehicle.status = damageFee > 0 ? 'MAINTENANCE' : 'CLEANING';
          vehicle.odometer = item.checkin_odometer;
        }
      }

      // Giống backend: phụ thu luôn ghi thành công nợ UNPAID, nhân viên xác nhận thu từng khoản sau
      const fees: [DebtType, number, string][] = [
        ['DAMAGE_COMPENSATION', damageFee, item.penalty_reason || 'Bồi thường hư hại khi trả xe'],
        ['LOST_ACCESSORY', accessoryFee, item.accessory_reason || 'Thiếu phụ kiện khi trả xe'],
        ['OTHER', cleaningFee, item.cleaning_reason || 'Phí vệ sinh xe bẩn nặng'],
        ['LATE_RETURN', lateFee, `Trả xe trễ ${hoursLate.toFixed(1)} giờ`],
      ];
      for (const [debt_type, amount, description] of fees) {
        if (amount <= 0) continue;
        db.debts.unshift({
          debt_id: makeDemoId('debt'),
          customer_id: ag.customer_id,
          agreement_id: ag.agreement_id,
          item_id: dbItem.item_id,
          debt_type,
          amount,
          due_date: new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10),
          description,
          status: 'UNPAID',
          created_at: nowIso,
        });
      }
      if (penalty > 0) {
        const cust = db.customers.find((c) => c.customer_id === ag.customer_id);
        if (cust) cust.is_restricted = true;
      }
    }

    ag.checkin_customer_signature = dto.customer_signature || null;
    ag.checkin_staff_signature = dto.staff_signature || null;
    ag.status = 'COMPLETED';
    saveDemoDb(db);

    return {
      success: true,
      message: 'Tiếp nhận trả xe hoàn tất',
      agreement_id: ag.agreement_id,
      status: ag.status,
      totalPenalty,
    };
  }

  // Backend tự tính phí trễ hạn và ghi từng loại phụ thu thành công nợ UNPAID. Trang check-in cho
  // nhân viên xác nhận thu từng khoản sau khi nhận xe thành công, không tự gạch nợ.
  const items = await Promise.all(
    dto.items.map(async (item) => ({
      ...item,
      checkin_photos: await uploadInspectionPhotos(
        dto.agreement_id,
        'checkin',
        item.item_id,
        item.checkin_photos,
      ),
    })),
  );
  return adminApiClient<Record<string, unknown>>('/operations/checkin', {
    method: 'POST',
    body: JSON.stringify({ ...dto, items }),
  });
}

/**
 * [FE-ADMIN-03] Biên bản giao nhận (ảnh 4 góc, ODO, phụ kiện lúc giao / nhận) của hợp đồng.
 */
export async function fetchAgreementInspection(agreementId: string): Promise<AgreementInspection> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    const ag = db.agreements.find((a) => a.agreement_id === agreementId);
    if (!ag) throw new Error('Không tìm thấy hợp đồng');
    return {
      agreement_id: ag.agreement_id,
      customer_id: ag.customer_id,
      status: ag.status,
      pickup_branch_id: ag.pickup_branch_id,
      return_branch_id: ag.return_branch_id,
      expected_pickup_at: ag.expected_pickup_at,
      expected_return_at: ag.expected_return_at,
      checkout_customer_signature: ag.checkout_customer_signature,
      checkout_staff_signature: ag.checkout_staff_signature,
      checkin_customer_signature: ag.checkin_customer_signature,
      checkin_staff_signature: ag.checkin_staff_signature,
      items: (ag.items || []).map((i) => ({
        item_id: i.item_id,
        status: i.status,
        vehicle: i.vehicle
          ? {
              vehicle_id: i.vehicle.vehicle_id,
              license_plate: i.vehicle.license_plate,
              model_id: i.vehicle.model_id,
            }
          : null,
        accessories: i.accessories || [],
        checkout: {
          odometer: i.checkout_odometer,
          condition: i.checkout_condition,
          photos: i.checkout_photos || [],
          at: i.actual_pickup_at,
        },
        checkin: {
          odometer: i.checkin_odometer,
          condition: i.checkin_condition,
          photos: i.checkin_photos || [],
          at: i.actual_return_at,
          penalty_amount: Number(i.penalty_amount || 0),
        },
      })),
    };
  }

  return adminApiClient<AgreementInspection>(
    `/operations/inspections/${encodeURIComponent(agreementId)}`,
  );
}
