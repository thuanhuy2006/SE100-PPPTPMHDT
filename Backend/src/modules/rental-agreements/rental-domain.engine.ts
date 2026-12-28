import { VehicleType } from '@shared/types';
import { toVietnamDateKey } from '../../core/time/vietnam-date';

export interface ScheduleInterval {
  vehicle_id: string;
  start_at: string;
  end_at: string;
  from_branch_id: string;
  to_branch_id: string;
  source: 'AGREEMENT' | 'TRANSFER' | 'MAINTENANCE';
}

export interface UnassignedBookingDemand {
  agreement_id: string;
  model_id: string;
  pickup_branch_id: string;
  return_branch_id: string;
  expected_pickup_at: string;
  expected_return_at: string;
  buffer_days: number;
}

const DAY_MS = 86_400_000;

/**
 * Determines whether a physical vehicle is free during [targetPickupIso, targetReturnIso]
 * (respecting bufferDays around each busy interval) and what its expected branch location
 * is at targetPickupIso.
 */
export function computeExpectedVehicleBranch(
  vehicle: {
    vehicle_id: string;
    current_branch_id: string;
    status: string;
    odometer?: number;
    last_maintenance_odo?: number;
    maintenance_interval_km?: number;
    insurance_expiry_date?: string | null;
  },
  intervals: ScheduleInterval[],
  targetPickupIso: string,
  targetReturnIso: string,
  bufferDays = 1,
): { availableForWindow: boolean; expectedBranchId: string | null } {
  // Hard-blocked vehicle statuses
  if (['DECOMMISSIONED', 'LOST', 'MAINTENANCE'].includes(vehicle.status)) {
    return { availableForWindow: false, expectedBranchId: null };
  }

  // Maintenance threshold check
  const intervalKm = vehicle.maintenance_interval_km ?? 2000;
  const lastOdo = vehicle.last_maintenance_odo ?? 0;
  const currentOdo = vehicle.odometer ?? 0;
  if (intervalKm > 0 && currentOdo >= lastOdo + intervalKm) {
    return { availableForWindow: false, expectedBranchId: null };
  }

  const pickupMs = new Date(targetPickupIso).getTime();
  const returnMs = new Date(targetReturnIso).getTime();
  const bufferMs = Math.max(0, bufferDays) * DAY_MS;

  // Mandatory civil liability insurance check (> targetReturnIso date)
  if (vehicle.insurance_expiry_date) {
    const expiryMs = new Date(`${vehicle.insurance_expiry_date.slice(0, 10)}T23:59:59Z`).getTime();
    if (expiryMs <= returnMs) {
      return { availableForWindow: false, expectedBranchId: null };
    }
  }

  const vehicleIntervals = intervals
    .filter((i) => i.vehicle_id === vehicle.vehicle_id)
    .sort((a, b) => new Date(a.end_at).getTime() - new Date(b.end_at).getTime());

  let lastIntervalBeforePickup: ScheduleInterval | null = null;

  for (const interval of vehicleIntervals) {
    const startMs = new Date(interval.start_at).getTime();
    const endMs = new Date(interval.end_at).getTime();

    // Check overlap including buffer days on both ends of the busy interval
    const bufferedStartMs = startMs - bufferMs;
    const bufferedEndMs = endMs + bufferMs;

    if (bufferedStartMs < returnMs && bufferedEndMs > pickupMs) {
      return { availableForWindow: false, expectedBranchId: null };
    }

    if (bufferedEndMs <= pickupMs) {
      lastIntervalBeforePickup = interval;
    }
  }

  if (lastIntervalBeforePickup) {
    return {
      availableForWindow: true,
      expectedBranchId: lastIntervalBeforePickup.to_branch_id,
    };
  }

  // If currently IN_TRANSIT with no known schedule completing before pickup, cannot rely on it
  if (vehicle.status === 'IN_TRANSIT') {
    return { availableForWindow: false, expectedBranchId: null };
  }

  return {
    availableForWindow: true,
    expectedBranchId: vehicle.current_branch_id,
  };
}

/**
 * [AGREEMENT-ALGO-01] Real-time Model Slot Availability Algorithm
 * Combines expected vehicle location, buffer days, insurance/maintenance checks,
 * and unassigned booking demands (both overlapping and prior one-way outbound).
 */
export function calculateModelSlotAvailability(params: {
  branchId: string;
  modelId: string;
  pickupAt: string;
  returnAt: string;
  requestedQuantity: number;
  bufferDays?: number;
  vehicles: any[];
  intervals: ScheduleInterval[];
  unassignedDemands: UnassignedBookingDemand[];
}): {
  available: boolean;
  remainingSlots: number;
  physicalSupply: number;
  unassignedDemand: number;
  candidateVehicleIds: string[];
} {
  const bufferDays = params.bufferDays ?? 1;
  const pickupMs = new Date(params.pickupAt).getTime();
  const returnMs = new Date(params.returnAt).getTime();
  const bufferMs = Math.max(0, bufferDays) * DAY_MS;

  const modelVehicles = params.vehicles.filter((v) => v.model_id === params.modelId);
  const candidateVehicleIds: string[] = [];

  for (const v of modelVehicles) {
    const check = computeExpectedVehicleBranch(
      v,
      params.intervals,
      params.pickupAt,
      params.returnAt,
      bufferDays,
    );
    if (check.availableForWindow && check.expectedBranchId === params.branchId) {
      candidateVehicleIds.push(v.vehicle_id);
    }
  }

  const physicalSupply = candidateVehicleIds.length;

  let unassignedDemand = 0;
  for (const d of params.unassignedDemands) {
    if (d.model_id !== params.modelId || d.pickup_branch_id !== params.branchId) {
      continue;
    }

    const dBufferMs = Math.max(0, d.buffer_days ?? bufferDays) * DAY_MS;
    const dStartMs = new Date(d.expected_pickup_at).getTime();
    const dEndMs = new Date(d.expected_return_at).getTime();

    const overlapsWithBuffer =
      dStartMs - dBufferMs < returnMs && dEndMs + dBufferMs > pickupMs;

    const isPriorOneWayOutbound =
      d.return_branch_id !== params.branchId && dStartMs <= pickupMs;

    if (overlapsWithBuffer || isPriorOneWayOutbound) {
      unassignedDemand += 1;
    }
  }

  const remainingSlots = Math.max(0, physicalSupply - unassignedDemand);
  return {
    available: remainingSlots >= params.requestedQuantity,
    remainingSlots,
    physicalSupply,
    unassignedDemand,
    candidateVehicleIds,
  };
}

/**
 * GPLX mô tô trong nước (A1, A, A2) không thời hạn, nên bỏ trống ngày hết hạn là hợp lệ.
 * Chỉ bằng quốc tế (IDP) bắt buộc khai ngày hết hạn. Đã khai ngày thì vẫn xét như thường.
 */
export function isLicenseExpiryMissing(c: any): boolean {
  return !c.license_expiry_date && String(c.license_class || '').toUpperCase() === 'INTERNATIONAL';
}

/** [NV-06] Khách dùng hộ chiếu phải khai ngày hết hạn; CCCD không xét. */
function isPassportExpiryMissing(c: any): boolean {
  return c.id_type === 'PASSPORT' && !c.id_expiry_date;
}

/** [NV-06] Vì sao hộ chiếu không dùng được tới ngày trả xe; null khi hợp lệ hoặc khách dùng CCCD. */
export function passportProblem(c: any, returnAt: string): string | null {
  if (isPassportExpiryMissing(c)) {
    return 'Hồ sơ khách hàng còn thiếu ngày hết hạn hộ chiếu; vui lòng bổ sung trước';
  }
  // Hết hạn đúng ngày trả xe (giờ Việt Nam) cũng không nhận
  if (c.id_type === 'PASSPORT' && String(c.id_expiry_date).slice(0, 10) <= toVietnamDateKey(returnAt)) {
    return 'Hộ chiếu phải còn hạn sau ngày trả xe dự kiến';
  }
  return null;
}

/** Hồ sơ KYC online đủ giấy tờ (số + ảnh CCCD/Hộ chiếu, GPLX, ngày sinh) để tự xác minh sơ bộ. */
export function isKycComplete(c: any): boolean {
  if (!c) return false;
  const needBack = (c.id_type || 'CCCD') === 'CCCD';
  return !!(
    c.id_number &&
    !isPassportExpiryMissing(c) &&
    c.id_front_image_url &&
    (!needBack || c.id_back_image_url) &&
    c.date_of_birth &&
    c.license_number &&
    c.license_class &&
    !isLicenseExpiryMissing(c) &&
    c.license_image_url
  );
}

/**
 * Validates customer legal profile, unpaid debts, age >= 18, license expiry > returnAt,
 * and 2025 Driver License Class A1/A displacement rules (Section 7.3).
 * [NV-06] Passport holders also need a passport that expires after the return date.
 */
export function validateCustomerLegalAndLicenseEligibility(params: {
  customer: any;
  unpaidDebts: any[];
  models: { model_name?: string; displacement?: number | null; vehicle_type?: VehicleType | string }[];
  pickupAt: string;
  returnAt: string;
}): { eligible: boolean; reason?: string } {
  const { customer, unpaidDebts, models, pickupAt, returnAt } = params;

  if (!customer) {
    return { eligible: false, reason: 'Không tìm thấy hồ sơ khách hàng' };
  }

  if (customer.is_restricted) {
    return {
      eligible: false,
      reason: 'Tài khoản đang bị hạn chế do vi phạm hoặc còn công nợ quá hạn',
    };
  }

  if (unpaidDebts && unpaidDebts.length > 0) {
    return {
      eligible: false,
      reason: 'Bạn còn công nợ chưa thanh toán, vui lòng tất toán trước khi đặt xe',
    };
  }

  // [NV-06] Xét trước KYC để hồ sơ hộ chiếu cũ chưa có ngày hết hạn được báo đúng chỗ còn thiếu
  const passportReason = passportProblem(customer, returnAt);
  if (passportReason) {
    return { eligible: false, reason: passportReason };
  }

  // ORIGINAL_VERIFIED: nhân viên đã đối chiếu bản gốc. PRE_VERIFIED chỉ hợp lệ khi đủ giấy tờ online.
  const kycOk =
    customer.kyc_status === 'ORIGINAL_VERIFIED' ||
    (customer.kyc_status === 'PRE_VERIFIED' && isKycComplete(customer));
  if (!kycOk) {
    return {
      eligible: false,
      reason:
        'Hồ sơ KYC chưa hoàn tất: vui lòng cập nhật CCCD/Hộ chiếu và GPLX (kèm ảnh) trước khi đặt xe',
    };
  }

  // [BE3-25] Thiếu dữ liệu thì không kiểm tra được tuổi / GPLX, nên từ chối thay vì bỏ qua
  const missing = [
    !customer.date_of_birth && 'ngày sinh',
    !customer.license_class && 'hạng GPLX',
    isLicenseExpiryMissing(customer) && 'ngày hết hạn GPLX',
  ].filter(Boolean);
  if (missing.length > 0) {
    return {
      eligible: false,
      reason: `Hồ sơ khách hàng còn thiếu ${missing.join(', ')}; vui lòng bổ sung trước khi đặt xe`,
    };
  }

  // Age >= 18 at pickup date
  if (customer.date_of_birth) {
    const dob = new Date(customer.date_of_birth);
    const pickupDate = new Date(pickupAt);
    let age = pickupDate.getUTCFullYear() - dob.getUTCFullYear();
    const m = pickupDate.getUTCMonth() - dob.getUTCMonth();
    if (m < 0 || (m === 0 && pickupDate.getUTCDate() < dob.getUTCDate())) {
      age -= 1;
    }
    if (age < 18) {
      return { eligible: false, reason: 'Bạn phải đủ 18 tuổi tại ngày nhận xe' };
    }
  }

  // Driver license expiry > expected return date
  if (customer.license_expiry_date) {
    const licenseExpiryMs = new Date(`${customer.license_expiry_date.slice(0, 10)}T23:59:59Z`).getTime();
    const returnMs = new Date(returnAt).getTime();
    if (licenseExpiryMs <= returnMs) {
      return {
        eligible: false,
        reason: 'GPLX hết hạn trước ngày trả xe dự kiến',
      };
    }
  }

  // 2025 Driver License Class vs Displacement check
  const licenseClass = String(customer.license_class).toUpperCase();
  const issueDateStr = customer.license_issue_date
    ? String(customer.license_issue_date).slice(0, 10)
    : null;
  const issuedBefore2025 = issueDateStr ? issueDateStr < '2025-01-01' : false;

  for (const model of models) {
    const displacement = model.displacement ?? 110;
    const isElectric = model.vehicle_type === 'ELECTRIC';

    if (isElectric || displacement <= 50) {
      continue;
    }

    if (licenseClass === 'A1') {
      if (issuedBefore2025) {
        if (displacement >= 175) {
          return {
            eligible: false,
            reason: `GPLX hạng A1 (cấp trước 01/01/2025) chỉ được lái xe dưới 175cc (${model.model_name || 'xe đã chọn'}: ${displacement}cc)`,
          };
        }
      } else {
        if (displacement > 125) {
          return {
            eligible: false,
            reason: `GPLX hạng A1 (cấp từ 01/01/2025) chỉ được lái xe tối đa 125cc (${model.model_name || 'xe đã chọn'}: ${displacement}cc)`,
          };
        }
      }
    }
  }

  return { eligible: true };
}

export interface PromotionContext {
  promo: any;
  totalRentalAmount: number;
  rentalDays?: number | null;
  branchId?: string | null;
  modelIds?: string[] | null;
  nowIso?: string;
  ignoreDateRange?: boolean;
}

/**
 * [BE3-26] Quy tắc khuyến mãi dùng chung cho mã nhập tay và mã tự chọn. Trả về lý do từ chối, hoặc null nếu hợp lệ.
 * Ngày tính theo giờ Việt Nam. Mã giới hạn dòng xe chỉ áp dụng khi TẤT CẢ xe trong đơn đều phù hợp,
 * vì tiền giảm được tính trên tổng đơn.
 */
export function getPromotionIneligibleReason(params: PromotionContext): string | null {
  const { promo, totalRentalAmount, rentalDays, branchId, modelIds, ignoreDateRange } = params;
  if (!promo || promo.status !== 'ACTIVE') {
    return `Mã khuyến mãi "${promo?.code ?? ''}" không còn hiệu lực`;
  }

  if (!ignoreDateRange) {
    const today = toVietnamDateKey(params.nowIso);
    if (today < String(promo.start_date).slice(0, 10) || today > String(promo.end_date).slice(0, 10)) {
      return 'Mã khuyến mãi đã hết hạn hoặc chưa tới ngày áp dụng';
    }
  }

  if (promo.usage_limit != null && Number(promo.used_count || 0) >= Number(promo.usage_limit)) {
    return 'Mã khuyến mãi đã hết lượt sử dụng';
  }

  const minAmount = Number(promo.min_rental_amount || 0);
  if (totalRentalAmount < minAmount) {
    return `Đơn hàng chưa đạt giá trị tối thiểu ${minAmount.toLocaleString('vi-VN')}đ để áp dụng voucher`;
  }

  const minDays = Number(promo.min_rental_days || 1);
  if (minDays > 1 && (rentalDays == null || rentalDays < minDays)) {
    return `Mã khuyến mãi yêu cầu thời gian thuê tối thiểu ${minDays} ngày`;
  }

  const branches = promo.applicable_branch_ids;
  if (Array.isArray(branches) && branches.length > 0 && (!branchId || !branches.includes(branchId))) {
    return 'Mã khuyến mãi không áp dụng cho chi nhánh đã chọn';
  }

  const models = promo.applicable_model_ids;
  if (
    Array.isArray(models) &&
    models.length > 0 &&
    (!modelIds?.length || !modelIds.every((id) => models.includes(id)))
  ) {
    return 'Mã khuyến mãi không áp dụng cho dòng xe đã chọn';
  }

  return null;
}

/**
 * Computes discount for a single promotion if applicable, or returns null if ineligible.
 */
export function evaluateSinglePromotion(
  params: PromotionContext,
): { promotion_id: string; code: string; discount_amount: number; final_amount: number } | null {
  if (getPromotionIneligibleReason(params)) {
    return null;
  }
  const { promo, totalRentalAmount } = params;

  let discount = 0;
  const val = Number(promo.discount_value || 0);
  if (promo.discount_type === 'PERCENTAGE') {
    discount = (totalRentalAmount * val) / 100;
    if (promo.max_discount_amount) {
      discount = Math.min(discount, Number(promo.max_discount_amount));
    }
  } else {
    discount = Math.min(val, totalRentalAmount);
  }

  discount = Math.round(Math.max(0, Math.min(discount, totalRentalAmount)));
  return {
    promotion_id: promo.promotion_id,
    code: promo.code,
    discount_amount: discount,
    final_amount: totalRentalAmount - discount,
  };
}

/**
 * [FR-28] Evaluates either a requested promotion code or auto-selects the valid active
 * promotion campaign yielding the highest discount amount.
 */
export function selectBestPromotion(params: {
  promotions: any[];
  totalRentalAmount: number;
  rentalDays: number;
  branchId: string;
  modelIds: string[];
  requestedCode?: string;
  nowIso?: string;
}): {
  promotion_id: string | null;
  code: string | null;
  discount_amount: number;
  final_amount: number;
} {
  const { promotions, totalRentalAmount, rentalDays, branchId, modelIds, requestedCode, nowIso } =
    params;

  if (requestedCode) {
    const target = promotions.find(
      (p) => String(p.code).toUpperCase() === requestedCode.trim().toUpperCase(),
    );
    const evaluated = target
      ? evaluateSinglePromotion({
          promo: target,
          totalRentalAmount,
          rentalDays,
          branchId,
          modelIds,
          nowIso,
        })
      : null;

    if (!evaluated) {
      throw new Error(`Mã khuyến mãi '${requestedCode}' không hợp lệ hoặc không áp dụng được`);
    }
    return evaluated;
  }

  let best: {
    promotion_id: string | null;
    code: string | null;
    discount_amount: number;
    final_amount: number;
  } = {
    promotion_id: null,
    code: null,
    discount_amount: 0,
    final_amount: totalRentalAmount,
  };

  for (const promo of promotions || []) {
    const res = evaluateSinglePromotion({
      promo,
      totalRentalAmount,
      rentalDays,
      branchId,
      modelIds,
      nowIso,
    });
    if (res && res.discount_amount > best.discount_amount) {
      best = res;
    }
  }

  return best;
}

/**
 * [FR-08 / Section 6.6] Computes deposit and remaining balance when modifying a booking:
 * - Booking not yet deposited: the rate agreed at booking time applies to the new price.
 * - Booking already deposited (BE1-15): keep the paid deposit; whatever is still unpaid,
 *   including a price increase, goes into remaining_amount and is collected at check-out.
 */
export function computeModificationDeposit(params: {
  newNetAmount: number;
  /** Số tiền khách đã thực trả cho đơn (cọc + tiền thuê, trừ phần đã hoàn). */
  paidAmount: number;
  /** Tiền cọc đã thu (deposit_amount) khi đơn đã cọc. */
  paidDeposit: number;
  /** Tỷ lệ cọc đã chốt lúc đặt, 0..1. */
  depositRate: number;
}): {
  deposit_amount: number;
  additional_deposit_required: number;
  remaining_amount: number;
} {
  // Đơn chưa cọc: cọc vẫn theo tỷ lệ lúc đặt, tính trên giá mới
  if (params.paidAmount <= 0) {
    const deposit = Math.round(params.newNetAmount * params.depositRate);
    return {
      deposit_amount: deposit,
      additional_deposit_required: 0,
      remaining_amount: Math.max(0, params.newNetAmount - deposit),
    };
  }

  // [BE1-15] Đơn đã cọc: không thu thêm cọc. Mọi phần chưa trả (kể cả phần giá tăng)
  // nằm trong remaining_amount và được thu khi giao xe, nên đã trả + còn lại = giá mới.
  return {
    deposit_amount: params.paidDeposit,
    additional_deposit_required: 0,
    remaining_amount: Math.max(0, params.newNetAmount - params.paidAmount),
  };
}
