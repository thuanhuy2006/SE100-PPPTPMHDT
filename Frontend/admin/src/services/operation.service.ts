import { adminApiClient } from './api-client';
import { IS_DEMO_MODE, loadDemoDb, saveDemoDb, makeDemoId } from './demo-store';
import type {
  CheckoutAgreementDto,
  CheckinAgreementDto,
  CalculateSurchargeDto,
  SurchargeCalculationResult,
} from '@shared/types';

export interface CheckinAgreementPayload extends CheckinAgreementDto {
  has_new_damage?: boolean;
  surcharge_paid_now?: boolean;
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

    ag.status = 'CHECKED_OUT';
    saveDemoDb(db);
    return {
      success: true,
      message: 'Bàn giao xe (Check-out) thành công',
      agreement_id: ag.agreement_id,
      agreement: ag,
    };
  }

  return adminApiClient('/operations/checkout', {
    method: 'POST',
    body: JSON.stringify(dto),
  });
}

export async function checkinRentalAgreement(dto: CheckinAgreementPayload): Promise<any> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    const ag = db.agreements.find((a) => a.agreement_id === dto.agreement_id);
    if (!ag) throw new Error('Không tìm thấy hợp đồng');
    if (!['CHECKED_OUT', 'INCIDENT_PROCESSING'].includes(ag.status)) {
      throw new Error('Hợp đồng phải ở trạng thái CHECKED_OUT mới có thể tiếp nhận trả xe');
    }

    const nowIso = new Date().toISOString();
    let totalPenalty = 0;
    const hasNewDamage = !!dto.has_new_damage;
    const surchargePaidNow = dto.surcharge_paid_now ?? false;

    for (const item of dto.items) {
      const dbItem = (ag.items || []).find((i) => i.item_id === item.item_id);
      if (!dbItem) throw new Error('Không tìm thấy dòng xe trong hợp đồng');

      const checkoutOdo = dbItem.checkout_odometer || 0;
      if (item.checkin_odometer < checkoutOdo) {
        throw new Error(
          `ODO trả xe (${item.checkin_odometer}) không được nhỏ hơn ODO lúc nhận (${checkoutOdo})`,
        );
      }

      const penalty = Math.max(0, Number(item.damage_penalty) || 0);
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
          vehicle.status = hasNewDamage ? 'MAINTENANCE' : 'CLEANING';
          vehicle.odometer = item.checkin_odometer;
        }
      }

      if (penalty > 0) {
        if (surchargePaidNow) {
          db.transactions.unshift({
            transaction_id: makeDemoId('tx'),
            agreement_id: ag.agreement_id,
            branch_id: ag.return_branch_id,
            transaction_type: 'SURCHARGE',
            payment_method: 'CASH',
            amount: penalty,
            status: 'SUCCESS',
            created_at: nowIso,
          });
        } else {
          db.debts.unshift({
            debt_id: makeDemoId('debt'),
            customer_id: ag.customer_id,
            agreement_id: ag.agreement_id,
            item_id: dbItem.item_id,
            debt_type: hasNewDamage ? 'DAMAGE_COMPENSATION' : 'LATE_RETURN',
            amount: penalty,
            due_date: new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10),
            description:
              item.penalty_reason || 'Phụ thu hư hại / trễ hạn / thiếu phụ kiện khi trả xe',
            status: 'UNPAID',
            created_at: nowIso,
          });
          const cust = db.customers.find((c) => c.customer_id === ag.customer_id);
          if (cust) cust.is_restricted = true;
        }
      }
    }

    if (ag.remaining_amount > 0) {
      db.transactions.unshift({
        transaction_id: makeDemoId('tx'),
        agreement_id: ag.agreement_id,
        branch_id: ag.return_branch_id,
        transaction_type: 'RENTAL_PAYMENT',
        payment_method: 'CASH',
        amount: ag.remaining_amount,
        status: 'SUCCESS',
        created_at: nowIso,
      });
      ag.remaining_amount = 0;
    }

    ag.payment_status = 'FULLY_PAID';
    ag.status = 'COMPLETED';
    saveDemoDb(db);

    return {
      success: true,
      message: 'Tiếp nhận trả xe hoàn tất',
      agreement_id: ag.agreement_id,
      status: ag.status,
      totalPenalty,
      surchargePaidNow,
      vehicleStatus: hasNewDamage ? 'MAINTENANCE' : 'CLEANING',
    };
  }

  return adminApiClient('/operations/checkin', {
    method: 'POST',
    body: JSON.stringify(dto),
  });
}
