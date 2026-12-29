import {
  Injectable,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Logger,
  NotFoundException,
  NotImplementedException,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  AgreementRefund,
  AvailabilityCheckResponse,
  CancelReason,
  AlternativeSuggestion,
  ModifyBookingResponse,
  Vehicle,
} from '@shared/types';
import { randomUUID } from 'node:crypto';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { applyWritePlan, WritePlanOp } from '../../core/supabase/write-plan';
import { CreateBookingDto } from './dto/create-booking.dto';
import { AssignVehicleDto } from './dto/assign-vehicle.dto';
import { QueryAgreementDto } from './dto/query-agreement.dto';
import { ModifyBookingDto } from './dto/modify-booking.dto';
import { ExtendRentalDto } from './dto/extend-rental.dto';
import { SwapVehicleDto } from './dto/swap-vehicle.dto';
import { PromotionsService } from '../promotions/promotions.service';
import { CustomersService } from '../customers/customers.service';
import { SystemSettingsService } from '../system-settings/system-settings.service';
import {
  ScheduleInterval,
  UnassignedBookingDemand,
  calculateModelSlotAvailability,
  validateCustomerLegalAndLicenseEligibility,
  selectBestPromotion,
  evaluateSinglePromotion,
  computeModificationDeposit,
  computeExpectedVehicleBranch,
  passportProblem,
} from './rental-domain.engine';
import {
  assertBranchAccess,
  BranchScopedUser,
  getRestrictedBranchId,
} from '../../core/auth/branch-scope.helper';
import { AUTO_OVERDUE_INCIDENT_DESCRIPTION } from '../incidents/incident.constants';
import { auditLogOp } from '../audit-logs/audit-log.op';
import { agreementLock } from './agreement-progress';
import { planAgreementRefund } from '../payments/refund-plan';
import { publishChange } from '../../core/realtime/realtime-hub';

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
/** Phụ kiện phát theo mỗi xe khi khách không chọn. */
const DEFAULT_ACCESSORIES = [
  { name: 'Mũ bảo hiểm', quantity: 2 },
  { name: 'Áo mưa', quantity: 1 },
  { name: 'Giá đỡ điện thoại', quantity: 1 },
];
/** [BE1-18] Sai lệch đồng hồ cho phép với đơn online khi kiểm tra giờ nhận xe không ở quá khứ. */
const ONLINE_PICKUP_TOLERANCE_MS = 5 * 60_000;
/** [BE1-18] Đơn tại quầy được ghi giờ nhận trễ tối đa 30 phút (khách đã đứng ở quầy). */
const WALK_IN_PICKUP_TOLERANCE_MS = 30 * 60_000;
/** [BE1-18] Khách không đến: quá 20:00 (giờ VN) ngày nhận, hoặc 2 giờ sau giờ hẹn nếu muộn hơn. */
const NO_SHOW_DAY_END_HOUR_VN = 20;
const NO_SHOW_MIN_WAIT_MS = 2 * HOUR_MS;
/** Giờ Việt Nam (Asia/Ho_Chi_Minh) là UTC+7, không có giờ mùa hè. */
const VN_UTC_OFFSET_HOURS = 7;
const STAFF_ROLES = ['ADMIN', 'MANAGER', 'STAFF'];

/** RPC của migration 014: tạo đơn có khóa theo (chi nhánh, dòng xe). */
export const CREATE_BOOKING_RPC = 'fn_create_booking_locked';

type SchedulingSnapshot = {
  vehicles: any[];
  intervals: ScheduleInterval[];
  unassignedDemands: UnassignedBookingDemand[];
  models: any[];
  branches: any[];
  /** [BE1-14] Số ngày đệm giữa hai hợp đồng của cùng một xe, một giá trị chung lấy từ cấu hình (NV-06). */
  bufferDays: number;
  /** Mọi hợp đồng còn hiệu lực đã đọc trong lần đọc này (dùng cho kiểm tra lại có khóa, BE1-09). */
  agreementIds: string[];
};

type BookingCaller = BranchScopedUser & {
  profile?: BranchScopedUser['profile'] & { customer_id?: string };
};

/**
 * ============================================================================
 * RENTAL AGREEMENTS SERVICE (HIGH COMPLEXITY - CORE DOMAIN)
 * ============================================================================
 * Assigned to: THUẬN
 * Domain: Vehicle Booking, Availability Algorithm, 15-Min Expiration, & Assignment
 *
 * Core Business Rules:
 * 1. Booking by Vehicle Model: Customers book by model (`model_id`), not by
 *    license plate initially (unless Walk-in immediate checkout).
 * 2. Hold Expiration: New online bookings start at `PENDING_DEPOSIT` with
 *    `booking_expires_at = now() + booking_hold_minutes` (system_settings, default 15).
 * 3. Availability Algorithm: Real-time overlapping calendar check with expected
 *    vehicle branch location, buffer days, insurance expiry, and maintenance ODO.
 * 4. Physical Vehicle Assignment & Equivalent Swap: Assigned by staff before
 *    dispatch/checkout matching model, branch, and status = 'AVAILABLE'.
 * ============================================================================
 */
@Injectable()
export class RentalAgreementsService {
  constructor(
    private supabaseService: SupabaseService,
    private promotionsService: PromotionsService,
    private customersService: CustomersService,
    private systemSettingsService: SystemSettingsService,
  ) {}

  /**
   * [BE1-11] Lỗi đọc DB phải báo lỗi rõ ràng, không được coi như "không có dữ liệu"
   * (vd. sai khóa Supabase thì khách thấy "hết xe" thay vì báo lỗi).
   */
  private throwIfReadError(error: any, what: string): void {
    if (error) {
      throw new ServiceUnavailableException(
        `Không đọc được ${what} từ cơ sở dữ liệu: ${error.message || error}`,
      );
    }
  }

  private readonly logger = new Logger(RentalAgreementsService.name);
  private warnedMissingBookingRpc = false;

  private async loadSchedulingSnapshot(excludeAgreementId?: string): Promise<SchedulingSnapshot> {
    const client = this.supabaseService.getClient();
    const nowIso = new Date().toISOString();

    const [{ buffer_days: bufferDays }, vehiclesRes, agreementsRes, transfersRes, modelsRes, branchesRes] = await Promise.all([
      this.systemSettingsService.get(),
      client.from('vehicles').select('*'),
      client
        .from('rental_agreements')
        .select('*, items:rental_agreement_items(*)')
        .in('status', ['PENDING_DEPOSIT', 'CONFIRMED', 'CHECKED_OUT', 'INCIDENT_PROCESSING']),
      client
        .from('transfer_orders')
        .select('*, items:transfer_order_items(*)')
        .in('status', ['PENDING', 'APPROVED', 'IN_TRANSIT']),
      client.from('vehicle_models').select('*').eq('status', 'ACTIVE'),
      client.from('branches').select('*').eq('status', 'ACTIVE'),
    ]);

    this.throwIfReadError(vehiclesRes.error, 'danh sách xe');
    this.throwIfReadError(agreementsRes.error, 'danh sách hợp đồng');
    this.throwIfReadError(transfersRes.error, 'danh sách lệnh điều chuyển');
    this.throwIfReadError(modelsRes.error, 'danh sách dòng xe');
    this.throwIfReadError(branchesRes.error, 'danh sách chi nhánh');

    const vehicles = vehiclesRes.data || [];
    const rawAgreements = agreementsRes.data || [];
    const rawTransfers = transfersRes.data || [];
    const models = modelsRes.data || [];
    const branches = branchesRes.data || [];

    const intervals: ScheduleInterval[] = [];
    const unassignedDemands: UnassignedBookingDemand[] = [];

    for (const ag of rawAgreements) {
      if (excludeAgreementId && ag.agreement_id === excludeAgreementId) {
        continue;
      }
      if (
        ag.status === 'PENDING_DEPOSIT' &&
        ag.booking_expires_at &&
        new Date(ag.booking_expires_at).getTime() <= new Date(nowIso).getTime()
      ) {
        continue;
      }

      const items = ag.items || [];
      for (const item of items) {
        // [NV-01] Xe đã trả thì trống ngay, dù hợp đồng còn xe khác ở ngoài
        if (item.status === 'CANCELLED' || item.status === 'CHECKED_IN') {
          continue;
        }
        if (item.vehicle_id) {
          intervals.push({
            vehicle_id: item.vehicle_id,
            start_at: ag.expected_pickup_at,
            end_at: ag.expected_return_at,
            from_branch_id: ag.pickup_branch_id,
            to_branch_id: ag.return_branch_id,
            source: 'AGREEMENT',
          });
        } else {
          unassignedDemands.push({
            agreement_id: ag.agreement_id,
            model_id: item.model_id,
            pickup_branch_id: ag.pickup_branch_id,
            return_branch_id: ag.return_branch_id,
            expected_pickup_at: ag.expected_pickup_at,
            expected_return_at: ag.expected_return_at,
            buffer_days: bufferDays,
          });
        }
      }
    }

    for (const tr of rawTransfers) {
      const depIso = tr.expected_departure_at || tr.created_at || nowIso;
      const arrIso =
        tr.expected_arrival_at ||
        new Date(new Date(depIso).getTime() + DAY_MS).toISOString();
      const trItems = tr.items || [];
      for (const item of trItems) {
        if (item.status === 'CANCELLED') {
          continue;
        }
        intervals.push({
          vehicle_id: item.vehicle_id,
          start_at: depIso,
          end_at: arrIso,
          from_branch_id: tr.from_branch_id,
          to_branch_id: tr.to_branch_id,
          source: 'TRANSFER',
        });
      }
    }

    const agreementIds = rawAgreements.map((ag: any) => ag.agreement_id);
    return { vehicles, intervals, unassignedDemands, models, branches, bufferDays, agreementIds };
  }

  /**
   * TODO [AGREEMENT-ALGO-01] Real-time Model Availability Algorithm
   * Assigned to: THUẬN
   */
  async checkModelAvailability(
    branchId: string,
    modelId: string,
    pickupAt: string,
    returnAt: string,
    requestedQuantity = 1,
    options?: {
      excludeAgreementId?: string;
      includeAlternatives?: boolean;
      /** Dùng lại một lần đọc có sẵn (tạo đơn cần cùng snapshot cho kiểm tra có khóa). */
      snapshot?: SchedulingSnapshot;
    },
  ): Promise<AvailabilityCheckResponse> {
    if (!branchId || !modelId || !pickupAt || !returnAt) {
      throw new BadRequestException('Cần cung cấp branchId, modelId, pickupAt và returnAt');
    }
    const pickupMs = new Date(pickupAt).getTime();
    const returnMs = new Date(returnAt).getTime();
    if (isNaN(pickupMs) || isNaN(returnMs) || returnMs <= pickupMs) {
      throw new BadRequestException('Thời gian trả xe phải sau thời gian nhận xe');
    }

    const snapshot =
      options?.snapshot ?? (await this.loadSchedulingSnapshot(options?.excludeAgreementId));
    const { bufferDays } = snapshot;

    const calc = calculateModelSlotAvailability({
      branchId,
      modelId,
      pickupAt,
      returnAt,
      requestedQuantity,
      bufferDays,
      vehicles: snapshot.vehicles,
      intervals: snapshot.intervals,
      unassignedDemands: snapshot.unassignedDemands,
    });

    const response: AvailabilityCheckResponse = {
      available: calc.available,
      remainingSlots: calc.remainingSlots,
      physicalSupply: calc.physicalSupply,
      unassignedDemand: calc.unassignedDemand,
    };

    const shouldIncludeAlternatives = options?.includeAlternatives ?? !calc.available;
    if (shouldIncludeAlternatives && !calc.available) {
      const targetModel = snapshot.models.find((m) => m.model_id === modelId);
      const alternativeModels: AlternativeSuggestion['alternativeModels'] = [];
      const alternativeBranches: AlternativeSuggestion['alternativeBranches'] = [];

      // 1. Equivalent models at the same branch
      for (const m of snapshot.models) {
        if (m.model_id === modelId) continue;
        if (targetModel && m.vehicle_type !== targetModel.vehicle_type) continue;
        const altCalc = calculateModelSlotAvailability({
          branchId,
          modelId: m.model_id,
          pickupAt,
          returnAt,
          requestedQuantity,
          bufferDays,
          vehicles: snapshot.vehicles,
          intervals: snapshot.intervals,
          unassignedDemands: snapshot.unassignedDemands,
        });
        if (altCalc.remainingSlots > 0) {
          alternativeModels.push({
            model_id: m.model_id,
            model_name: m.model_name,
            brand: m.brand,
            vehicle_type: m.vehicle_type,
            displacement: m.displacement,
            daily_rent_price: Number(m.daily_rent_price),
            remainingSlots: altCalc.remainingSlots,
          });
        }
      }

      // 2. Neighboring branches with the requested model available
      for (const b of snapshot.branches) {
        if (b.branch_id === branchId) continue;
        const branchCalc = calculateModelSlotAvailability({
          branchId: b.branch_id,
          modelId,
          pickupAt,
          returnAt,
          requestedQuantity,
          bufferDays,
          vehicles: snapshot.vehicles,
          intervals: snapshot.intervals,
          unassignedDemands: snapshot.unassignedDemands,
        });
        if (branchCalc.remainingSlots >= requestedQuantity) {
          alternativeBranches.push({
            branch_id: b.branch_id,
            branch_name: b.branch_name,
            address: b.address,
            remainingSlots: branchCalc.remainingSlots,
          });
        }
      }

      response.alternatives = { alternativeModels, alternativeBranches };
    }

    return response;
  }

  private async verifyCustomerAndModelsEligibility(
    customerId: string,
    models: any[],
    pickupAt: string,
    returnAt: string,
  ): Promise<void> {
    const client = this.supabaseService.getClient();

    // Try peer CustomersService first, fallback to direct Supabase query if NotImplementedException
    try {
      const peerCheck = await this.customersService.checkEligibility(customerId, undefined, {
        models,
        pickupAt,
        returnAt,
      });
      if (!peerCheck.eligible) {
        throw new BadRequestException(peerCheck.reason || 'Khách hàng không đủ điều kiện thuê xe');
      }
    } catch (err) {
      if (!(err instanceof NotImplementedException)) {
        throw err;
      }
    }

    const [custRes, debtsRes] = await Promise.all([
      client.from('customers').select('*').eq('customer_id', customerId).single(),
      client
        .from('receivable_debts')
        .select('*')
        .eq('customer_id', customerId)
        .eq('status', 'UNPAID'),
    ]);

    if (!custRes.data) {
      throw new NotFoundException(`Không tìm thấy khách hàng '${customerId}'`);
    }

    const check = validateCustomerLegalAndLicenseEligibility({
      customer: custRes.data,
      unpaidDebts: debtsRes.data || [],
      models,
      pickupAt,
      returnAt,
    });

    if (!check.eligible) {
      throw new BadRequestException(check.reason || 'Khách hàng không đủ điều kiện thuê xe');
    }
  }

  private async calculatePromotionDiscount(params: {
    promotionCode?: string;
    existingPromotionId?: string | null;
    totalRentalAmount: number;
    rentalDays: number;
    branchId: string;
    modelIds: string[];
  }): Promise<{
    promotion_id: string | null;
    code: string | null;
    discount_amount: number;
    final_amount: number;
  }> {
    const client = this.supabaseService.getClient();

    if (params.promotionCode) {
      try {
        const res = await this.promotionsService.validateAndCalculate({
          code: params.promotionCode,
          total_rental_amount: params.totalRentalAmount,
          rental_days: params.rentalDays,
          branch_id: params.branchId,
          model_ids: params.modelIds,
        });
        return res;
      } catch (err) {
        if (!(err instanceof NotImplementedException)) {
          throw err;
        }
      }
    }

    const { data: promotions } = await client
      .from('promotions')
      .select('*')
      .eq('status', 'ACTIVE');

    const activePromos = promotions || [];

    // If modifying a booking that already had a locked-in holiday promotion, keep it if conditions still hold
    if (!params.promotionCode && params.existingPromotionId) {
      const existing = activePromos.find((p) => p.promotion_id === params.existingPromotionId);
      if (existing) {
        const retained = evaluateSinglePromotion({
          promo: existing,
          totalRentalAmount: params.totalRentalAmount,
          rentalDays: params.rentalDays,
          branchId: params.branchId,
          modelIds: params.modelIds,
          ignoreDateRange: true,
        });
        if (retained) {
          return retained;
        }
      }
    }

    try {
      return selectBestPromotion({
        promotions: activePromos,
        totalRentalAmount: params.totalRentalAmount,
        rentalDays: params.rentalDays,
        branchId: params.branchId,
        modelIds: params.modelIds,
        requestedCode: params.promotionCode,
      });
    } catch (err: any) {
      throw new BadRequestException(err.message || 'Mã khuyến mãi không hợp lệ');
    }
  }

  private async safeDecrementPromotionUsage(promotionId: string): Promise<void> {
    try {
      if (typeof this.promotionsService?.decrementUsage === 'function') {
        await this.promotionsService.decrementUsage(promotionId);
        return;
      }
    } catch (err) {
      if (!(err instanceof NotImplementedException)) {
        return;
      }
    }

    try {
      const client = this.supabaseService.getClient();
      const { data: promo } = await client
        .from('promotions')
        .select('*')
        .eq('promotion_id', promotionId)
        .single();

      if (promo && Number(promo.used_count || 0) > 0) {
        const newCount = Number(promo.used_count || 0) - 1;
        const newStatus =
          promo.status === 'EXPIRED' &&
          (promo.usage_limit == null || newCount < Number(promo.usage_limit))
            ? 'ACTIVE'
            : promo.status;
        await client
          .from('promotions')
          .update({ used_count: newCount, status: newStatus })
          .eq('promotion_id', promotionId);
      }
    } catch {
      // Best-effort rollback: không che khuất lỗi gốc của giao dịch đặt xe / xác nhận cọc
    }
  }

  private async safeIncrementPromotionUsage(promotionId: string): Promise<void> {
    try {
      await this.promotionsService.incrementUsage(promotionId);
      return;
    } catch (err) {
      if (!(err instanceof NotImplementedException)) {
        throw err;
      }
    }

    const client = this.supabaseService.getClient();
    const { data: promo } = await client
      .from('promotions')
      .select('*')
      .eq('promotion_id', promotionId)
      .single();

    if (promo) {
      const newCount = Number(promo.used_count || 0) + 1;
      const newStatus =
        promo.usage_limit != null && newCount >= Number(promo.usage_limit)
          ? 'EXPIRED'
          : promo.status;
      const { error } = await client
        .from('promotions')
        .update({ used_count: newCount, status: newStatus })
        .eq('promotion_id', promotionId);
      if (error) {
        throw new BadRequestException(`Không cập nhật được lượt dùng khuyến mãi: ${error.message}`);
      }
    }
  }

  /**
   * TODO [AGREEMENT-01] Create Booking & Initialize Agreement
   * Assigned to: THUẬN
   */
  async createBooking(dto: CreateBookingDto, callerUser?: BookingCaller): Promise<any> {
    if (!dto.items || dto.items.length === 0) {
      throw new BadRequestException('Cần có ít nhất một xe để tạo đơn đặt');
    }

    this.assertCanCreateBooking(dto, callerUser);

    const pickupMs = new Date(dto.expected_pickup_at).getTime();
    const returnMs = new Date(dto.expected_return_at).getTime();
    if (isNaN(pickupMs) || isNaN(returnMs) || returnMs <= pickupMs) {
      throw new BadRequestException('Thời gian trả xe phải sau thời gian nhận xe');
    }
    this.assertPickupNotInPast(pickupMs, dto.rental_channel === 'WALK_IN');

    const rentalDays = Math.max(1, Math.ceil((returnMs - pickupMs) / DAY_MS));
    const settings = await this.systemSettingsService.get();
    const client = this.supabaseService.getClient();

    // Group requested quantities by model_id
    const modelCounts = new Map<string, number>();
    for (const item of dto.items) {
      modelCounts.set(item.model_id, (modelCounts.get(item.model_id) || 0) + 1);
    }
    const requestedModelIds = Array.from(modelCounts.keys());

    // Fetch models metadata
    const { data: models, error: modelsError } = await client
      .from('vehicle_models')
      .select('*')
      .in('model_id', requestedModelIds);
    this.throwIfReadError(modelsError, 'dòng xe');

    const modelMap = new Map<string, any>();
    for (const m of models || []) {
      modelMap.set(m.model_id, m);
    }
    for (const modelId of requestedModelIds) {
      if (!modelMap.has(modelId)) {
        throw new NotFoundException(`Không tìm thấy dòng xe '${modelId}'`);
      }
    }

    // 1. Validate customer credit, age, license expiry, and 2025 A1/A displacement rules
    await this.verifyCustomerAndModelsEligibility(
      dto.customer_id,
       Array.from(modelMap.values()),
      dto.expected_pickup_at,
      dto.expected_return_at,
    );

    // 2. Check model availability at pickup branch (một lần đọc cho mọi dòng xe; [BE1-09] kết quả
    //    được kiểm tra lại trong khóa lúc ghi)
    const snapshot = await this.loadSchedulingSnapshot();
    const slotChecks: Array<{
      branch_id: string;
      model_id: string;
      pickup_at: string;
      return_at: string;
      buffer_days: number;
      quantity: number;
      remaining_slots: number;
      known_agreement_ids: string[];
    }> = [];
    for (const [modelId, qty] of modelCounts.entries()) {
      const avail = await this.checkModelAvailability(
        dto.pickup_branch_id,
        modelId,
        dto.expected_pickup_at,
        dto.expected_return_at,
        qty,
        { includeAlternatives: true, snapshot },
      );
      slotChecks.push({
        branch_id: dto.pickup_branch_id,
        model_id: modelId,
        pickup_at: dto.expected_pickup_at,
        return_at: dto.expected_return_at,
        buffer_days: snapshot.bufferDays,
        quantity: qty,
        remaining_slots: avail.remainingSlots,
        known_agreement_ids: snapshot.agreementIds,
      });
      if (!avail.available) {
        throw new ConflictException({
          message: `Xe ${modelMap.get(modelId)?.model_name || modelId} không còn sẵn tại trạm/thời gian đã chọn (cần ${qty}, còn ${avail.remainingSlots})`,
          remainingSlots: avail.remainingSlots,
          alternatives: avail.alternatives,
        });
      }
    }

    // 3. Compute pricing & apply requested or best active holiday promotion
    let totalRentalAmount = 0;
    for (const item of dto.items) {
      const model = modelMap.get(item.model_id);
      totalRentalAmount += Number(model.daily_rent_price) * rentalDays;
    }

    const promoResult = await this.calculatePromotionDiscount({
      promotionCode: dto.promotion_code,
      totalRentalAmount,
      rentalDays,
      branchId: dto.pickup_branch_id,
      modelIds: requestedModelIds,
    });

    const discountAmount = promoResult.discount_amount;
    const netAmount = Math.max(0, totalRentalAmount - discountAmount);

    const isImmediateWalkIn =
      dto.rental_channel === 'WALK_IN' && dto.immediate_checkout === true;

    const depositAmount = isImmediateWalkIn
      ? 0
      : Math.round((netAmount * settings.deposit_rate_percent) / 100);
    const remainingAmount = netAmount - depositAmount;
    const bookingExpiresAt = isImmediateWalkIn
      ? null
      : new Date(Date.now() + settings.booking_hold_minutes * 60_000).toISOString();
    const initialStatus = isImmediateWalkIn ? 'CONFIRMED' : 'PENDING_DEPOSIT';

    // 4. Xe chọn ngay tại quầy (Walk-in): kiểm tra trước khi ghi
    const requestedVehicleIds = dto.items.map((it) => it.vehicle_id).filter(Boolean) as string[];
    if (new Set(requestedVehicleIds).size !== requestedVehicleIds.length) {
      throw new BadRequestException('Mỗi xe chỉ được chọn một lần trong một đơn');
    }
    if (requestedVehicleIds.length > 0) {
      const { data: requestedVehicles, error: vehiclesError } = await client
        .from('vehicles')
        .select('*')
        .in('vehicle_id', requestedVehicleIds);
      this.throwIfReadError(vehiclesError, 'thông tin xe');
      for (const item of dto.items) {
        if (!item.vehicle_id) continue;
        const vehicle = (requestedVehicles || []).find((v: any) => v.vehicle_id === item.vehicle_id);
        this.assertVehicleAssignable(vehicle, item.vehicle_id, item.model_id, {
          pickup_branch_id: dto.pickup_branch_id,
          expected_return_at: dto.expected_return_at,
        });
      }
    }

    // 5. [BE1-09] Ghi hợp đồng, hạng mục và giữ xe trong MỘT transaction
    const agreementId = randomUUID();
    const perItemDiscount = Math.floor(discountAmount / dto.items.length);

    // Bước chặn đặt đầu: xe chọn ngay phải còn AVAILABLE lúc ghi, nếu không cả đơn bị huỷ (409)
    const ops: WritePlanOp[] = requestedVehicleIds.map(
      (vehicleId): WritePlanOp => ({
        op: 'update',
        table: 'vehicles',
        label: `reserve vehicle ${vehicleId}`,
        match: { vehicle_id: vehicleId, status: 'AVAILABLE' },
        min_rows: 1,
        values: { status: 'RESERVED' },
      }),
    );
    ops.push(
      {
        op: 'insert',
        table: 'rental_agreements',
        values: {
          agreement_id: agreementId,
          customer_id: dto.customer_id,
          pickup_branch_id: dto.pickup_branch_id,
          return_branch_id: dto.return_branch_id,
          promotion_id: promoResult.promotion_id,
          rental_channel: dto.rental_channel || 'ONLINE',
          expected_pickup_at: dto.expected_pickup_at,
          expected_return_at: dto.expected_return_at,
          total_rental_amount: totalRentalAmount,
          discount_amount: discountAmount,
          deposit_amount: depositAmount,
          remaining_amount: remainingAmount,
          payment_status: 'UNPAID',
          status: initialStatus,
          booking_expires_at: bookingExpiresAt,
          late_grace_hours: settings.late_grace_hours,
          note: dto.note || null,
        },
      },
    );

    dto.items.forEach((item, idx) => {
      const model = modelMap.get(item.model_id);
      ops.push({
        op: 'insert',
        table: 'rental_agreement_items',
        values: {
          agreement_id: agreementId,
          model_id: item.model_id,
          vehicle_id: item.vehicle_id || null,
          daily_price: Number(model.daily_rent_price),
          rental_days: rentalDays,
          discount_amount:
            idx === 0
              ? discountAmount - perItemDiscount * (dto.items.length - 1)
              : perItemDiscount,
          accessories: item.accessories || DEFAULT_ACCESSORIES,
          status: 'RESERVED',
          penalty_amount: 0,
        },
      });
    });

    const shouldConsumePromo = Boolean(isImmediateWalkIn && promoResult.promotion_id);
    if (shouldConsumePromo) {
      await this.safeIncrementPromotionUsage(promoResult.promotion_id!);
    }

    try {
      await this.persistBookingLocked(slotChecks, ops);
    } catch (err) {
      if (shouldConsumePromo) {
        await this.safeDecrementPromotionUsage(promoResult.promotion_id!);
      }
      throw err;
    }

    return {
      message: isImmediateWalkIn
        ? 'Đã tạo hợp đồng thuê trực tiếp, sẵn sàng giao xe'
        : `Đặt xe thành công. Vui lòng thanh toán cọc ${settings.deposit_rate_percent}% trong vòng ${settings.booking_hold_minutes} phút.`,
      agreement_id: agreementId,
      status: initialStatus,
      rental_channel: dto.rental_channel || 'ONLINE',
      total_rental_amount: totalRentalAmount,
      discount_amount: discountAmount,
      deposit_amount: depositAmount,
      remaining_amount: remainingAmount,
      booking_expires_at: bookingExpiresAt,
    };
  }

  /**
   * [BE1-09] Ghi đơn mới qua RPC `fn_create_booking_locked` (migration 014): khóa theo
   * (chi nhánh, dòng xe), kiểm tra lại chỗ trống trong khóa rồi ghi cả kế hoạch trong một
   * transaction. Hết chỗ trong lúc xử lý thì trả 409 và không ghi gì.
   * DB chưa có migration 014: vẫn ghi nguyên tử qua applyWritePlan nhưng không có khóa.
   */
  private async persistBookingLocked(slotChecks: any[], ops: WritePlanOp[]): Promise<void> {
    const client = this.supabaseService.getClient();
    if (typeof client?.rpc === 'function') {
      const { error } = await client.rpc(CREATE_BOOKING_RPC, {
        p_slot_checks: slotChecks,
        p_ops: ops,
      });
      if (!error) {
        void publishChange(client, ops);
        return;
      }

      const message = String(error.message || error);
      const code = String(error.code || '');
      const missingRpc =
        code === 'PGRST202' ||
        code === '42883' ||
        message.includes('Could not find the function') ||
        message.includes(`function public.${CREATE_BOOKING_RPC}`);
      if (!missingRpc) {
        // Hợp đồng đã đổi kể từ lúc đọc (lock_version), không phải do hết xe
        if (message.includes('WRITE_PLAN_GUARD') && message.includes(' on rental_agreements ')) {
          throw new ConflictException('Đơn đặt vừa được thay đổi ở nơi khác. Vui lòng tải lại rồi thử lại.');
        }
        if (message.includes('BOOKING_SLOT_TAKEN') || message.includes('WRITE_PLAN_GUARD')) {
          throw new ConflictException(
            'Xe vừa được khách khác đặt trong lúc bạn xử lý, không còn đủ xe cho đơn này. Vui lòng chọn lại.',
          );
        }
        throw new BadRequestException(`Không thể ghi hợp đồng thuê: ${message}`);
      }
      if (!this.warnedMissingBookingRpc) {
        this.warnedMissingBookingRpc = true;
        this.logger.warn(
          `RPC ${CREATE_BOOKING_RPC} chưa có trên DB (chưa áp migration 014) -> ghi không có khóa chống đặt trùng`,
        );
      }
    }
    await applyWritePlan(client, ops);
  }

  /** Điều kiện để một xe vật lý được gán cho hạng mục (dùng khi gán xe và khi đặt Walk-in). */
  private assertVehicleAssignable(
    vehicle: any,
    vehicleId: string,
    modelId: string,
    agreement: { pickup_branch_id: string; expected_return_at: string },
  ): void {
    if (!vehicle) {
      throw new NotFoundException(`Không tìm thấy xe '${vehicleId}'`);
    }
    if (vehicle.model_id !== modelId) {
      throw new BadRequestException(
        `Dòng xe không khớp: yêu cầu '${modelId}', nhưng xe là '${vehicle.model_id}'`,
      );
    }
    if (vehicle.current_branch_id !== agreement.pickup_branch_id) {
      throw new BadRequestException('Xe hiện không ở chi nhánh nhận xe của hợp đồng');
    }
    if (vehicle.status !== 'AVAILABLE') {
      throw new BadRequestException(
        `Xe '${vehicle.license_plate}' không ở trạng thái AVAILABLE (trạng thái hiện tại: '${vehicle.status}')`,
      );
    }
    // Verify mandatory civil liability insurance covers expected_return_at
    if (vehicle.insurance_expiry_date) {
      const expiryMs = new Date(`${vehicle.insurance_expiry_date.slice(0, 10)}T23:59:59Z`).getTime();
      const returnMs = new Date(agreement.expected_return_at).getTime();
      if (expiryMs <= returnMs) {
        throw new BadRequestException(
          `Bảo hiểm trách nhiệm dân sự bắt buộc của xe '${vehicle.license_plate}' hết hạn trước ngày trả xe dự kiến`,
        );
      }
    }
  }

  /**
   * [FR-08 / Section 6.6] Modify Booking Before Pickup Date
   */
  async modifyBooking(
    agreementId: string,
    dto: ModifyBookingDto,
    callerUser?: { role?: string; profile?: { id?: string; customer_id?: string } },
  ): Promise<ModifyBookingResponse> {
    const { slotChecks, ops, result } = await this.planBookingChange(agreementId, dto, callerUser);
    if (slotChecks.length > 0) {
      await this.persistBookingLocked(slotChecks, ops);
    } else {
      // Không chiếm thêm chỗ nào nên không cần khóa đặt xe (fn_create_booking_locked từ chối danh sách rỗng)
      await applyWritePlan(this.supabaseService.getClient(), ops);
    }
    return { message: 'Chỉnh sửa đơn đặt thành công', ...result };
  }

  /** [NV-02] Số tiền sau khi sửa đơn, cùng phép tính và điều kiện với lúc lưu, không ghi gì. */
  async previewModifyBooking(
    agreementId: string,
    dto: ModifyBookingDto,
    callerUser?: { role?: string; profile?: { id?: string; customer_id?: string } },
  ): Promise<ModifyBookingResponse> {
    const { result } = await this.planBookingChange(agreementId, dto, callerUser);
    return { message: 'Xem trước, chưa lưu thay đổi', ...result };
  }

  /**
   * [NV-06] Tỷ lệ cọc của một đơn chờ cọc, suy từ chính số tiền đã chốt lúc đặt: đổi cấu hình
   * không làm đổi cọc của đơn cũ. Đơn miễn phí (net = 0) không suy được nên lấy cấu hình.
   */
  private async depositRateOf(agreement: any): Promise<number> {
    const net = Number(agreement.total_rental_amount || 0) - Number(agreement.discount_amount || 0);
    if (net > 0) return Math.round((Number(agreement.deposit_amount || 0) / net) * 100) / 100;
    return (await this.systemSettingsService.get()).deposit_rate_percent / 100;
  }

  private async planBookingChange(
    agreementId: string,
    dto: ModifyBookingDto,
    callerUser?: { role?: string; profile?: { id?: string; customer_id?: string } },
  ): Promise<{ slotChecks: any[]; ops: WritePlanOp[]; result: Omit<ModifyBookingResponse, 'message'> }> {
    const client = this.supabaseService.getClient();
    const { data: agreement } = await client
      .from('rental_agreements')
      .select('*, items:rental_agreement_items(*)')
      .eq('agreement_id', agreementId)
      .single();

    if (!agreement) {
      throw new NotFoundException(`Không tìm thấy hợp đồng thuê '${agreementId}'`);
    }

    this.assertAgreementOwnership(agreement, callerUser);

    if (!['PENDING_DEPOSIT', 'CONFIRMED'].includes(agreement.status)) {
      throw new BadRequestException(
        `Không thể chỉnh sửa đơn đặt ở trạng thái '${agreement.status}'. Chỉ đơn ở trạng thái PENDING_DEPOSIT hoặc CONFIRMED mới được chỉnh sửa.`,
      );
    }

    // Quá giờ hẹn thì hủy đơn là mất cọc, nên khách không được tự bớt xe hay rút ngày để lấy lại tiền
    if (
      callerUser?.role === 'CUSTOMER' &&
      new Date(agreement.expected_pickup_at).getTime() <= Date.now()
    ) {
      throw new BadRequestException('Đã qua giờ hẹn nhận xe, vui lòng liên hệ trạm để đổi đơn');
    }

    const newPickupBranchId = dto.pickup_branch_id || agreement.pickup_branch_id;
    const newReturnBranchId = dto.return_branch_id || agreement.return_branch_id;
    const newPickupAt = dto.expected_pickup_at || agreement.expected_pickup_at;
    const newReturnAt = dto.expected_return_at || agreement.expected_return_at;

    const pickupMs = new Date(newPickupAt).getTime();
    const returnMs = new Date(newReturnAt).getTime();
    if (isNaN(pickupMs) || isNaN(returnMs) || returnMs <= pickupMs) {
      throw new BadRequestException('Thời gian trả xe phải sau thời gian nhận xe');
    }
    if (dto.expected_pickup_at && dto.expected_pickup_at !== agreement.expected_pickup_at) {
      this.assertPickupNotInPast(pickupMs, false);
    }

    const rentalDays = Math.max(1, Math.ceil((returnMs - pickupMs) / DAY_MS));

    const activeOldItems: any[] = (agreement.items || []).filter((it: any) => it.status !== 'CANCELLED');
    const targetItems = this.matchBookingItems(activeOldItems, dto.items);

    const countByModel = (items: { model_id: string }[]) => {
      const counts = new Map<string, number>();
      for (const item of items) counts.set(item.model_id, (counts.get(item.model_id) || 0) + 1);
      return counts;
    };
    const modelCounts = countByModel(targetItems);
    const oldModelCounts = countByModel(activeOldItems);
    const requestedModelIds = Array.from(modelCounts.keys());

    const scheduleChanged =
      newPickupBranchId !== agreement.pickup_branch_id ||
      pickupMs !== new Date(agreement.expected_pickup_at).getTime() ||
      returnMs !== new Date(agreement.expected_return_at).getTime();
    // [NV-02] Chỉ bớt xe thì không chiếm thêm chỗ, nên không được từ chối vì hết xe hay điều kiện đặt
    const modelsToCheck = Array.from(modelCounts.entries()).filter(
      ([modelId, qty]) => scheduleChanged || qty > (oldModelCounts.get(modelId) || 0),
    );

    const { data: models, error: modelsError } = await client
      .from('vehicle_models')
      .select('*')
      .in('model_id', requestedModelIds);
    this.throwIfReadError(modelsError, 'dòng xe');

    const modelMap = new Map<string, any>();
    for (const m of models || []) {
      modelMap.set(m.model_id, m);
    }
    for (const modelId of requestedModelIds) {
      if (!modelMap.has(modelId)) {
        throw new NotFoundException(`Không tìm thấy dòng xe '${modelId}'`);
      }
    }

    const slotChecks: any[] = [];
    let snapshot: SchedulingSnapshot | null = null;
    if (modelsToCheck.length > 0) {
      // Verify customer license class eligibility against updated models & dates
      await this.verifyCustomerAndModelsEligibility(
        agreement.customer_id,
        Array.from(modelMap.values()),
        newPickupAt,
        newReturnAt,
      );

      // Check slot availability excluding THIS agreementId so it doesn't block itself.
      // [BE1-19] Một lần đọc cho mọi dòng xe, và kết quả được kiểm tra lại trong khóa lúc ghi
      // (fn_create_booking_locked) như lúc tạo đơn. known_agreement_ids có cả đơn này nên các
      // hạng mục cũ của chính đơn không bị tính là đơn mới chen vào.
      snapshot = await this.loadSchedulingSnapshot(agreementId);
      for (const [modelId, qty] of modelsToCheck) {
        const avail = await this.checkModelAvailability(
          newPickupBranchId,
          modelId,
          newPickupAt,
          newReturnAt,
          qty,
          { excludeAgreementId: agreementId, snapshot },
        );
        slotChecks.push({
          branch_id: newPickupBranchId,
          model_id: modelId,
          pickup_at: newPickupAt,
          return_at: newReturnAt,
          buffer_days: snapshot.bufferDays,
          quantity: qty,
          remaining_slots: avail.remainingSlots,
          known_agreement_ids: Array.from(new Set([...snapshot.agreementIds, agreementId])),
        });
        if (!avail.available) {
          throw new ConflictException(
            `Xe ${modelMap.get(modelId)?.model_name || modelId} không còn đủ chỗ để chỉnh sửa đơn đặt`,
          );
        }
      }
    }

    // [NV-02] Xe giữ lại tính theo đơn giá đã chốt trong đơn, xe thêm hoặc đổi dòng tính giá hiện tại
    const priceOf = (item: (typeof targetItems)[number]) =>
      Number(item.kept ? item.old.daily_price : modelMap.get(item.model_id).daily_rent_price);
    let newTotalRentalAmount = 0;
    for (const item of targetItems) {
      newTotalRentalAmount += priceOf(item) * rentalDays;
    }

    const promoResult = await this.calculatePromotionDiscount({
      promotionCode: dto.promotion_code,
      existingPromotionId: agreement.promotion_id,
      totalRentalAmount: newTotalRentalAmount,
      rentalDays,
      branchId: newPickupBranchId,
      modelIds: requestedModelIds,
    });

    const newNetAmount = Math.max(0, newTotalRentalAmount - promoResult.discount_amount);
    const isDeposited =
      agreement.payment_status === 'DEPOSITED' || agreement.payment_status === 'FULLY_PAID';
    const paidDeposit = isDeposited ? Number(agreement.deposit_amount || 0) : 0;
    // [BE1-15] Tính theo số tiền khách thực trả (đơn đã trả đủ thì trả nhiều hơn tiền cọc)
    const paidAmount = isDeposited ? await this.computeNetPaidAmount(agreement) : 0;

    const depositCalc = computeModificationDeposit({
      newNetAmount,
      paidAmount,
      paidDeposit,
      // Đơn CONFIRMED chưa trả gì là đơn tại quầy không cần cọc: mọi khoản còn lại thu lúc giao xe
      depositRate: agreement.status === 'CONFIRMED' ? 0 : await this.depositRateOf(agreement),
    });
    // Đơn đã trả đủ mà giá tăng thì quay lại "đã cọc" cho đến khi thu nốt lúc giao xe
    const nextPaymentStatus = isDeposited
      ? depositCalc.remaining_amount > 0
        ? 'DEPOSITED'
        : 'FULLY_PAID'
      : agreement.payment_status;

    // [BE1-11] Mọi thay đổi ghi trong MỘT transaction. Bước đầu chặn: đơn phải còn
    // PENDING_DEPOSIT / CONFIRMED lúc ghi (không sửa đơn vừa bị huỷ tự động).
    // Hạng mục cũ được giữ hoặc ghi đè tại chỗ (giữ item_id), thừa thì thêm, thiếu thì
    // huỷ hạng mục cũ, nên lỗi giữa chừng không còn làm mất xe trong đơn.
    const ops: WritePlanOp[] = [
      {
        op: 'update',
        table: 'rental_agreements',
        label: 'modify booking',
        match: {
          agreement_id: agreementId,
          status: { in: ['PENDING_DEPOSIT', 'CONFIRMED'] },
          ...agreementLock(agreement),
        },
        min_rows: 1,
        values: {
          pickup_branch_id: newPickupBranchId,
          return_branch_id: newReturnBranchId,
          promotion_id: promoResult.promotion_id,
          expected_pickup_at: newPickupAt,
          expected_return_at: newReturnAt,
          total_rental_amount: newTotalRentalAmount,
          discount_amount: promoResult.discount_amount,
          deposit_amount: depositCalc.deposit_amount,
          remaining_amount: depositCalc.remaining_amount,
          payment_status: nextPaymentStatus,
          note: dto.note ?? agreement.note,
        },
      },
    ];

    // Nhả xe đã gán (chỉ khi xe còn đang giữ chỗ)
    const releaseVehicle = (vehicleId: string): void => {
      ops.push({
        op: 'update',
        table: 'vehicles',
        match: { vehicle_id: vehicleId, status: { in: ['RESERVED', 'AVAILABLE'] } },
        values: { status: 'AVAILABLE' },
      });
    };
    // [BE1-19] Giữ xe đã gán chỉ khi xe vẫn hợp lệ với chi nhánh và khung giờ mới;
    // ngược lại bỏ gán và nhả xe (nhân viên gán lại lúc giao xe).
    const stillFits = (item: any): boolean => {
      if (!scheduleChanged || !snapshot) return true;
      const vehicle = snapshot.vehicles.find((v: any) => v.vehicle_id === item.vehicle_id);
      if (!vehicle || vehicle.model_id !== item.model_id) return false;
      const fit = computeExpectedVehicleBranch(vehicle, snapshot.intervals, newPickupAt, newReturnAt, snapshot.bufferDays);
      return fit.availableForWindow && fit.expectedBranchId === newPickupBranchId;
    };

    const perItemDiscount = Math.floor(promoResult.discount_amount / targetItems.length);
    targetItems.forEach((item, idx) => {
      const { old } = item;
      const keepVehicle = item.kept && (!old.vehicle_id || stillFits(old));
      if (old?.vehicle_id && !keepVehicle) releaseVehicle(old.vehicle_id);

      const values: Record<string, any> = {
        rental_days: rentalDays,
        discount_amount:
          idx === 0
            ? promoResult.discount_amount - perItemDiscount * (targetItems.length - 1)
            : perItemDiscount,
        ...(item.accessories ? { accessories: item.accessories } : {}),
        ...(keepVehicle ? {} : { vehicle_id: null }),
        ...(item.kept
          ? {}
          : { model_id: item.model_id, daily_price: priceOf(item), status: 'RESERVED', penalty_amount: 0 }),
      };
      if (old) {
        ops.push({
          op: 'update',
          table: 'rental_agreement_items',
          label: item.kept ? 'keep booking item' : 'replace booking item',
          match: { item_id: old.item_id, agreement_id: agreementId },
          min_rows: 1,
          values,
        });
      } else {
        ops.push({
          op: 'insert',
          table: 'rental_agreement_items',
          values: { agreement_id: agreementId, accessories: DEFAULT_ACCESSORIES, ...values },
        });
      }
    });

    for (const removed of activeOldItems.filter((old) => !targetItems.some((item) => item.old === old))) {
      if (removed.vehicle_id) releaseVehicle(removed.vehicle_id);
      ops.push({
        op: 'update',
        table: 'rental_agreement_items',
        match: { item_id: removed.item_id, agreement_id: agreementId },
        values: { status: 'CANCELLED', vehicle_id: null },
      });
    }

    // Đổi đơn làm giá giảm dưới số khách đã trả: ghi phần trả dư là khoản chờ hoàn (như BE1-17)
    const overpaidAmount = isDeposited ? Math.max(0, Math.round(paidAmount - newNetAmount)) : 0;
    ops.push(
      ...(await planAgreementRefund(client, overpaidAmount, {
        agreement_id: agreementId,
        branch_id: newPickupBranchId,
        reason: `REFUND_REQUIRED: Đổi đơn làm giá giảm, hoàn phần khách trả dư (${overpaidAmount} đ)`,
      })),
    );

    const oldNetAmount = Number(agreement.total_rental_amount || 0) - Number(agreement.discount_amount || 0);
    return {
      slotChecks,
      ops,
      result: {
        refund_amount: overpaidAmount,
        agreement_id: agreementId,
        total_rental_amount: newTotalRentalAmount,
        discount_amount: promoResult.discount_amount,
        price_difference: newNetAmount - oldNetAmount,
        deposit_amount: depositCalc.deposit_amount,
        additional_deposit_required: depositCalc.additional_deposit_required,
        remaining_amount: depositCalc.remaining_amount,
      },
    };
  }

  /**
   * [NV-02] Ghép danh sách xe mới với các hạng mục đang có. `kept`: giữ nguyên hạng mục (cùng dòng xe).
   * Danh sách không có `item_id` nào là cách gọi cũ: thay lần lượt từng hạng mục, bỏ xe đã gán.
   */
  private matchBookingItems(
    activeOldItems: any[],
    items: ModifyBookingDto['items'],
  ): { old?: any; model_id: string; kept: boolean; accessories?: any[] }[] {
    if (!items) {
      return activeOldItems.map((old) => ({ old, model_id: old.model_id, kept: true }));
    }
    if (items.length === 0) {
      throw new BadRequestException('Đơn phải còn ít nhất một xe; muốn bỏ hết xe thì hủy đơn');
    }
    const ids = items.map((it) => it.item_id).filter(Boolean);
    if (new Set(ids).size !== ids.length) {
      throw new BadRequestException('Mỗi hạng mục chỉ được xuất hiện một lần trong danh sách xe');
    }
    return items.map((it, idx) => {
      const old = it.item_id
        ? activeOldItems.find((o) => o.item_id === it.item_id)
        : ids.length === 0
          ? activeOldItems[idx]
          : undefined;
      if (it.item_id && !old) {
        throw new BadRequestException(`Hạng mục '${it.item_id}' không có trong đơn hoặc đã bị bỏ`);
      }
      return {
        old,
        model_id: it.model_id,
        kept: Boolean(it.item_id) && old.model_id === it.model_id,
        accessories: it.accessories,
      };
    });
  }

  /**
   * TODO [AGREEMENT-02] Assign Physical Vehicle to Agreement Item
   * Assigned to: THUẬN
   */
  async assignPhysicalVehicle(dto: AssignVehicleDto, callerUser?: BranchScopedUser): Promise<any> {
    const client = this.supabaseService.getClient();

    const { data: item } = await client
      .from('rental_agreement_items')
      .select('*, agreement:rental_agreements(*)')
      .eq('item_id', dto.item_id)
      .single();

    if (!item) {
      throw new NotFoundException(`Không tìm thấy hạng mục '${dto.item_id}' của hợp đồng`);
    }

    let agreement = item.agreement;
    if (!agreement) {
      const { data: agData } = await client
        .from('rental_agreements')
        .select('*')
        .eq('agreement_id', item.agreement_id)
        .single();
      agreement = agData;
    }

    if (!agreement || !['CONFIRMED', 'PENDING_DEPOSIT'].includes(agreement.status)) {
      throw new BadRequestException(
        'Chỉ có thể gán xe khi hợp đồng ở trạng thái CONFIRMED hoặc PENDING_DEPOSIT',
      );
    }

    assertBranchAccess(
      callerUser,
      [agreement.pickup_branch_id],
      'Bạn không có quyền gán xe cho hợp đồng của chi nhánh khác',
    );

    const { data: vehicle, error: vehicleError } = await client
      .from('vehicles')
      .select('*')
      .eq('vehicle_id', dto.vehicle_id)
      .maybeSingle();
    this.throwIfReadError(vehicleError, 'thông tin xe');
    this.assertVehicleAssignable(vehicle, dto.vehicle_id, item.model_id, agreement);

    if (item.status === 'CANCELLED') {
      throw new BadRequestException('Hạng mục này đã bị hủy, không thể gán xe');
    }

    // [BE1-11] Ghi trong MỘT transaction, các bước chặn đặt đầu:
    // 1. hợp đồng vẫn còn PENDING_DEPOSIT / CONFIRMED (không gán xe cho đơn vừa bị huỷ);
    // 2. xe mới vẫn AVAILABLE lúc ghi (không bị đơn khác giành mất).
    const ops: WritePlanOp[] = [
      {
        op: 'update',
        table: 'rental_agreements',
        label: 'agreement still open for assignment',
        match: {
          agreement_id: agreement.agreement_id,
          status: { in: ['CONFIRMED', 'PENDING_DEPOSIT'] },
        },
        min_rows: 1,
        values: { updated_at: new Date().toISOString() },
      },
      {
        op: 'update',
        table: 'vehicles',
        label: 'reserve assigned vehicle',
        match: { vehicle_id: dto.vehicle_id, status: 'AVAILABLE' },
        min_rows: 1,
        values: { status: 'RESERVED' },
      },
      {
        op: 'update',
        table: 'rental_agreement_items',
        label: 'assign item vehicle',
        match: { item_id: dto.item_id, agreement_id: agreement.agreement_id },
        min_rows: 1,
        values: { vehicle_id: dto.vehicle_id },
      },
    ];

    // Release previously assigned vehicle if re-assigning (chỉ khi xe đó còn đang giữ chỗ)
    if (item.vehicle_id && item.vehicle_id !== dto.vehicle_id) {
      ops.push({
        op: 'update',
        table: 'vehicles',
        match: { vehicle_id: item.vehicle_id, status: 'RESERVED' },
        values: { status: 'AVAILABLE' },
      });
    }

    await applyWritePlan(client, ops);

    return {
      success: true,
      message: `Đã gán xe '${vehicle.license_plate}' cho hạng mục '${dto.item_id}'`,
      item_id: dto.item_id,
      vehicle_id: dto.vehicle_id,
      license_plate: vehicle.license_plate,
    };
  }

  /**
   * [FR-30 / Scenarios 3 & 5] Swap Equivalent or Higher-Tier Vehicle Without Increasing Customer Price
   */
  async swapVehicle(
    agreementId: string,
    dto: SwapVehicleDto,
    callerUser?: BranchScopedUser,
  ): Promise<any> {
    const { ops, result } = await this.prepareSwapVehicle(agreementId, dto, callerUser);
    await applyWritePlan(this.supabaseService.getClient(), ops);
    return result;
  }

  /** [BE1-16] Trước khi nhận xe chỉ đổi ở trạm nhận; đang thuê thì đem xe từ trạm nhận hoặc trạm trả. */
  private replacementBranchIds(agreement: any): string[] {
    return agreement.status === 'CONFIRMED'
      ? [agreement.pickup_branch_id]
      : [agreement.pickup_branch_id, agreement.return_branch_id];
  }

  /** [BE1-16] Lý do một xe không thay được cho hạng mục, hoặc null nếu thay được. */
  private replacementProblem(agreement: any, item: any, vehicle: any, model: any): string | null {
    if (vehicle.status !== 'AVAILABLE') {
      return `Xe thay thế '${vehicle.license_plate}' không ở trạng thái AVAILABLE`;
    }
    if (!this.replacementBranchIds(agreement).includes(vehicle.current_branch_id)) {
      return agreement.status === 'CONFIRMED'
        ? 'Xe thay thế không ở chi nhánh nhận xe của hợp đồng'
        : 'Xe thay thế phải ở chi nhánh nhận xe hoặc chi nhánh trả xe của hợp đồng';
    }
    // Bảo hiểm TNDS bắt buộc phải còn hiệu lực đến hết ngày trả xe dự kiến
    if (vehicle.insurance_expiry_date && agreement.expected_return_at) {
      const expiryMs = new Date(`${String(vehicle.insurance_expiry_date).slice(0, 10)}T23:59:59Z`).getTime();
      if (expiryMs <= new Date(agreement.expected_return_at).getTime()) {
        return `Bảo hiểm trách nhiệm dân sự bắt buộc của xe thay thế '${vehicle.license_plate}' hết hạn trước ngày trả xe dự kiến`;
      }
    }
    const sameModel = vehicle.model_id === item.model_id;
    if (!sameModel && !(Number(model?.daily_rent_price) >= Number(item.daily_price))) {
      return 'Xe thay thế phải cùng dòng xe hoặc thuộc nhóm giá tương đương/cao hơn';
    }
    return null;
  }

  private async loadSwapTarget(
    agreementId: string,
    itemId: string,
    callerUser?: BranchScopedUser,
  ): Promise<{ agreement: any; item: any }> {
    const { data: agreement } = await this.supabaseService
      .getClient()
      .from('rental_agreements')
      .select('*, items:rental_agreement_items(*)')
      .eq('agreement_id', agreementId)
      .single();

    if (!agreement) {
      throw new NotFoundException(`Không tìm thấy hợp đồng thuê '${agreementId}'`);
    }

    assertBranchAccess(
      callerUser,
      [agreement.pickup_branch_id, agreement.return_branch_id],
      'Bạn không có quyền đổi xe cho hợp đồng thuộc chi nhánh khác',
    );

    if (!['CONFIRMED', 'CHECKED_OUT', 'INCIDENT_PROCESSING'].includes(agreement.status)) {
      throw new BadRequestException(`Không thể đổi xe cho hợp đồng ở trạng thái '${agreement.status}'`);
    }

    const item = (agreement.items || []).find((i: any) => i.item_id === itemId);
    if (!item) {
      throw new NotFoundException(`Không tìm thấy hạng mục '${itemId}' trong hợp đồng '${agreementId}'`);
    }
    // [NV-01] Hợp đồng nhiều xe: xe đã trả thì không còn gì để đổi
    if (item.status === 'CHECKED_IN') {
      throw new BadRequestException('Xe này đã được trả, không thể đổi sang xe khác');
    }
    return { agreement, item };
  }

  /**
   * [FE-ADMIN-16] Xe thay được cho một hạng mục, cùng điều kiện với lúc đổi xe. Gồm cả xe ở trạm kia
   * của hợp đồng, vì GET /vehicles chỉ trả xe thuộc trạm của người gọi.
   */
  async findReplacementVehicles(
    agreementId: string,
    itemId: string,
    callerUser?: BranchScopedUser,
  ): Promise<Vehicle[]> {
    const { agreement, item } = await this.loadSwapTarget(agreementId, itemId, callerUser);
    const { data, error } = await this.supabaseService
      .getClient()
      .from('vehicles')
      .select('*, model:vehicle_models(*), branch:branches(*)')
      .eq('status', 'AVAILABLE')
      .in('current_branch_id', this.replacementBranchIds(agreement));
    this.throwIfReadError(error, 'danh sách xe thay thế');

    const price = (v: any) => Number(v.model?.daily_rent_price) || 0;
    const otherModel = (v: any) => (v.model_id === item.model_id ? 0 : 1);
    return (data || [])
      .filter((v: any) => !this.replacementProblem(agreement, item, v, v.model))
      .sort((a: any, b: any) => otherModel(a) - otherModel(b) || price(a) - price(b));
  }

  /**
   * Kiểm tra điều kiện đổi xe và trả về các bước ghi (chưa ghi gì).
   * swapVehicle() chạy chúng ngay; xử lý sự cố (SWAP_VEHICLE) gộp chúng vào cùng
   * một transaction với việc đóng sự cố và ghi công nợ, và tự ghi trạng thái hợp đồng
   * (`keepAgreementStatus`) vì còn tùy sự cố của các xe khác.
   */
  async prepareSwapVehicle(
    agreementId: string,
    dto: SwapVehicleDto,
    callerUser?: BranchScopedUser,
    options: { keepAgreementStatus?: boolean } = {},
  ): Promise<{ ops: WritePlanOp[]; result: any }> {
    const client = this.supabaseService.getClient();

    const { agreement, item } = await this.loadSwapTarget(agreementId, dto.item_id, callerUser);

    const { data: newVehicle } = await client
      .from('vehicles')
      .select('*')
      .eq('vehicle_id', dto.new_vehicle_id)
      .single();

    if (!newVehicle) {
      throw new NotFoundException(`Không tìm thấy xe thay thế '${dto.new_vehicle_id}'`);
    }

    const { data: newModel } = await client
      .from('vehicle_models')
      .select('*')
      .eq('model_id', newVehicle.model_id)
      .single();

    const problem = this.replacementProblem(agreement, item, newVehicle, newModel);
    if (problem) {
      throw new BadRequestException(problem);
    }

    const oldVehicleId = item.vehicle_id;
    const markMaintenance = dto.mark_old_vehicle_maintenance ?? true;
    const targetNewStatus = agreement.status === 'CONFIRMED' ? 'RESERVED' : 'RENTED';

    // Bước chặn đặt đầu: xe thay thế phải vẫn AVAILABLE lúc ghi (không bị đơn khác giành mất)
    const ops: WritePlanOp[] = [
      {
        op: 'update',
        table: 'vehicles',
        label: 'reserve replacement vehicle',
        match: { vehicle_id: dto.new_vehicle_id, status: 'AVAILABLE' },
        min_rows: 1,
        values: { status: targetNewStatus },
      },
      // Keep item.daily_price unchanged (no extra charge to customer)
      {
        op: 'update',
        table: 'rental_agreement_items',
        label: 'swap item vehicle',
        match: {
          item_id: dto.item_id,
          agreement_id: agreementId,
          // Xe vừa được giao hoặc trả ở quầy khác thì 409, không đè lên hạng mục đã đổi trạng thái
          status: item.status,
        },
        min_rows: 1,
        values: {
          vehicle_id: dto.new_vehicle_id,
          model_id: newVehicle.model_id,
          // BE1-16: xe đã giao cho khách thì mốc ODO lúc giao phải là ODO của xe thay thế,
          // nếu không lúc trả xe sẽ bị so với ODO của xe cũ (có thể cao hơn) và bị từ chối.
          ...(targetNewStatus === 'RENTED' ? { checkout_odometer: Number(newVehicle.odometer ?? 0) } : {}),
        },
      },
    ];

    if (oldVehicleId) {
      ops.push({
        op: 'update',
        table: 'vehicles',
        match: { vehicle_id: oldVehicleId },
        values: { status: markMaintenance ? 'MAINTENANCE' : 'AVAILABLE' },
      });
    }

    // [BE1-24] Xe đã giao cho khách: lưu đoạn khách giữ xe cũ (migration 019), để phạt nguội
    // của xe cũ trong khoảng đó vẫn tìm ra khách sau khi hạng mục đã trỏ sang xe mới.
    if (oldVehicleId && targetNewStatus === 'RENTED') {
      const segmentStart = await this.findCurrentVehicleSegmentStart(item);
      ops.push({
        op: 'insert',
        table: 'rental_item_vehicle_history',
        values: {
          agreement_id: agreementId,
          item_id: dto.item_id,
          vehicle_id: oldVehicleId,
          started_at: segmentStart,
          ended_at: new Date().toISOString(),
          start_odometer: item.checkout_odometer ?? null,
          end_odometer: null,
          reason: dto.reason || null,
        },
      });
    }

    if (agreement.status === 'INCIDENT_PROCESSING' && !options.keepAgreementStatus) {
      ops.push({
        op: 'update',
        table: 'rental_agreements',
        label: 'resume agreement after swap',
        match: { agreement_id: agreementId, status: 'INCIDENT_PROCESSING' },
        min_rows: 1,
        values: { status: 'CHECKED_OUT' },
      });
    }

    return {
      ops,
      result: {
        success: true,
        message: 'Đổi xe thành công, không tăng giá thuê',
        agreement_id: agreementId,
        item_id: dto.item_id,
        old_vehicle_id: oldVehicleId,
        new_vehicle_id: dto.new_vehicle_id,
        daily_price: Number(item.daily_price),
      },
    };
  }

  /**
   * [FR-12 / Section 6.7 / Scenario 10] Extend Active Rental Duration
   */
  async extendRental(
    agreementId: string,
    dto: ExtendRentalDto,
    callerUser?: { role?: string; profile?: { id?: string; customer_id?: string } },
  ): Promise<any> {
    const client = this.supabaseService.getClient();

    const { data: agreement } = await client
      .from('rental_agreements')
      .select('*, items:rental_agreement_items(*), customer:customers(id_type, id_expiry_date)')
      .eq('agreement_id', agreementId)
      .single();

    if (!agreement) {
      throw new NotFoundException(`Không tìm thấy hợp đồng thuê '${agreementId}'`);
    }

    this.assertAgreementOwnership(agreement, callerUser);

    if (agreement.status !== 'CHECKED_OUT') {
      throw new BadRequestException('Chỉ có thể gia hạn hợp đồng đang thuê (CHECKED_OUT)');
    }

    const oldReturnMs = new Date(agreement.expected_return_at).getTime();
    const newReturnMs = new Date(dto.new_expected_return_at).getTime();
    if (isNaN(newReturnMs) || newReturnMs <= oldReturnMs) {
      throw new BadRequestException('new_expected_return_at phải sau expected_return_at hiện tại');
    }

    const passportReason = passportProblem(agreement.customer, dto.new_expected_return_at);
    if (passportReason) {
      throw new BadRequestException(passportReason);
    }

    const extraDays = Math.max(1, Math.ceil((newReturnMs - oldReturnMs) / DAY_MS));
    // [NV-01] Xe đã trả thì không gia hạn, không tính thêm tiền
    const items = (agreement.items || []).filter((it: any) => it.status === 'CHECKED_OUT');
    if (items.length === 0) {
      throw new BadRequestException('Mọi xe của hợp đồng đã trả, không còn xe để gia hạn');
    }

    // Check insurance and maintenance ODO thresholds on every currently rented vehicle
    for (const item of items) {
      if (!item.vehicle_id) continue;
      const { data: vehicle, error: vehicleError } = await client
        .from('vehicles')
        .select('*')
        .eq('vehicle_id', item.vehicle_id)
        .maybeSingle();
      this.throwIfReadError(vehicleError, 'thông tin xe');

      if (vehicle) {
        if (vehicle.insurance_expiry_date) {
          const expiryMs = new Date(`${vehicle.insurance_expiry_date.slice(0, 10)}T23:59:59Z`).getTime();
          if (expiryMs <= newReturnMs) {
            throw new ConflictException(
              `Bảo hiểm bắt buộc của xe '${vehicle.license_plate}' hết hạn trước ngày gia hạn yêu cầu. Vui lòng đến chi nhánh để đổi xe.`,
            );
          }
        }

        const intervalKm = vehicle.maintenance_interval_km ?? 2000;
        const lastOdo = vehicle.last_maintenance_odo ?? 0;
        if (intervalKm > 0 && Number(vehicle.odometer || 0) >= lastOdo + intervalKm) {
          throw new ConflictException(
            `Xe '${vehicle.license_plate}' đã đạt mốc ODO bảo dưỡng bắt buộc (${vehicle.odometer} km). Vui lòng đến chi nhánh để đổi xe.`,
          );
        }
      }
    }

    let additionalRentalAmount = 0;
    const itemOps: WritePlanOp[] = [];
    for (const item of items) {
      additionalRentalAmount += Number(item.daily_price) * extraDays;
      itemOps.push({
        op: 'update',
        table: 'rental_agreement_items',
        label: 'extend item',
        match: { item_id: item.item_id, agreement_id: agreementId, status: 'CHECKED_OUT' },
        min_rows: 1,
        values: { rental_days: Number(item.rental_days) + extraDays },
      });
    }

    const newTotalRentalAmount = Number(agreement.total_rental_amount) + additionalRentalAmount;
    const newRemainingAmount = Number(agreement.remaining_amount) + additionalRentalAmount;

    // [BE1-11] Hợp đồng và các hạng mục ghi cùng một transaction; hợp đồng phải còn CHECKED_OUT
    // và đúng phiên bản đã đọc (NV-01: một xe có thể vừa được trả ở trạm khác)
    await applyWritePlan(client, [
      {
        op: 'update',
        table: 'rental_agreements',
        label: 'extend rental',
        match: { agreement_id: agreementId, status: 'CHECKED_OUT', ...agreementLock(agreement) },
        min_rows: 1,
        values: {
          expected_return_at: dto.new_expected_return_at,
          total_rental_amount: newTotalRentalAmount,
          remaining_amount: newRemainingAmount,
          payment_status: newRemainingAmount > 0 ? 'DEPOSITED' : agreement.payment_status,
          note: dto.note || agreement.note,
        },
      },
      ...itemOps,
    ]);

    // Check if extending causes an upcoming slot shortage at return_branch_id (Scenario 3 & 10 warning)
    let shortageWarning = false;
    const snapshot = await this.loadSchedulingSnapshot();
    const warningWindowEndIso = new Date(newReturnMs + (snapshot.bufferDays + 2) * DAY_MS).toISOString();

    for (const item of items) {
      const avail = await this.checkModelAvailability(
        agreement.return_branch_id,
        item.model_id,
        agreement.expected_return_at,
        warningWindowEndIso,
        1,
        { includeAlternatives: false, snapshot },
      );
      if (!avail.available) {
        shortageWarning = true;
        break;
      }
    }

    return {
      success: true,
      message: shortageWarning
        ? // [BE1-23] Không có code gửi thông báo cho quản lý, nên không nói là đã thông báo
          'Đã gia hạn. Lưu ý: việc gia hạn có thể làm chi nhánh thiếu xe cho đơn sắp tới, vui lòng báo quản lý chi nhánh để điều phối.'
        : 'Gia hạn thuê xe thành công',
      agreement_id: agreementId,
      extra_days: extraDays,
      additional_rental_amount: additionalRentalAmount,
      total_rental_amount: newTotalRentalAmount,
      remaining_amount: newRemainingAmount,
      shortageWarning,
    };
  }

  /**
   * TODO [AGREEMENT-03] Confirm Deposit & Transition to CONFIRMED
   * Assigned to: THUẬN
   */
  async confirmDeposit(
    agreementId: string,
    transactionId?: string,
    callerUser?: BranchScopedUser,
  ): Promise<any> {
    const client = this.supabaseService.getClient();
    const { data: agreement } = await client
      .from('rental_agreements')
      .select('*')
      .eq('agreement_id', agreementId)
      .single();

    if (!agreement) {
      throw new NotFoundException(`Không tìm thấy hợp đồng thuê '${agreementId}'`);
    }

    assertBranchAccess(
      callerUser,
      [agreement.pickup_branch_id],
      'Bạn không có quyền xác nhận cọc cho hợp đồng của chi nhánh khác',
    );

    if (agreement.status !== 'PENDING_DEPOSIT') {
      throw new BadRequestException(
        `Không thể xác nhận đặt cọc cho hợp đồng ở trạng thái '${agreement.status}'`,
      );
    }

    // [BE3-16] Giữ lượt mã khuyến mãi trước khi xác nhận cọc để tránh xác nhận đơn khi mã đã hết lượt
    if (agreement.promotion_id) {
      await this.safeIncrementPromotionUsage(agreement.promotion_id);
    }

    // [BE1-11] Chỉ chuyển CONFIRMED khi đơn VẪN còn PENDING_DEPOSIT lúc ghi: nếu tác vụ
    // định kỳ vừa huỷ đơn hết hạn giữ chỗ thì không được làm đơn đó "sống lại" (409).
    try {
      await applyWritePlan(client, [
        {
          op: 'update',
          table: 'rental_agreements',
          label: 'confirm deposit',
          match: { agreement_id: agreementId, status: 'PENDING_DEPOSIT' },
          min_rows: 1,
          values: {
            status: 'CONFIRMED',
            payment_status: 'DEPOSITED',
            booking_expires_at: null,
          },
        },
        auditLogOp({
          user: callerUser,
          action: 'COLLECT_PAYMENT',
          entityType: 'RENTAL_AGREEMENT',
          entityId: agreementId,
          branchId: agreement.pickup_branch_id,
          after: { transaction_type: 'DEPOSIT', amount: Number(agreement.deposit_amount || 0) },
        }),
      ]);
    } catch (err) {
      if (agreement.promotion_id) {
        await this.safeDecrementPromotionUsage(agreement.promotion_id);
      }
      throw err;
    }

    return {
      success: true,
      message: 'Đã xác nhận đặt cọc và giữ xe',
      agreement_id: agreementId,
      status: 'CONFIRMED',
      payment_status: 'DEPOSITED',
      transaction_id: transactionId || null,
    };
  }

  /**
   * TODO [AGREEMENT-07] Confirm Full Rental Payment (70% Balance or Full Payment)
   * Assigned to: THUẬN
   */
  async confirmRentalPayment(
    agreementId: string,
    amount: number,
    transactionId?: string,
  ): Promise<any> {
    const client = this.supabaseService.getClient();
    const { data: agreement } = await client
      .from('rental_agreements')
      .select('*')
      .eq('agreement_id', agreementId)
      .single();

    if (!agreement) {
      throw new NotFoundException(`Không tìm thấy hợp đồng thuê '${agreementId}'`);
    }

    if (agreement.status === 'CANCELLED') {
      throw new ConflictException('Hợp đồng đã bị hủy, không thể ghi nhận thanh toán tiền thuê');
    }

    const newRemaining = Math.max(0, Number(agreement.remaining_amount) - Number(amount));
    const paymentStatus = newRemaining === 0 ? 'FULLY_PAID' : 'DEPOSITED';

    // [BE1-11] Ghi có kiểm tra lỗi và chặn đơn vừa bị hủy trong lúc xử lý
    await applyWritePlan(client, [
      {
        op: 'update',
        table: 'rental_agreements',
        label: 'record rental payment',
        match: { agreement_id: agreementId, status: { neq: 'CANCELLED' } },
        min_rows: 1,
        values: {
          remaining_amount: newRemaining,
          payment_status: paymentStatus,
        },
      },
    ]);

    return {
      success: true,
      message: 'Đã ghi nhận thanh toán tiền thuê',
      agreement_id: agreementId,
      remaining_amount: newRemaining,
      payment_status: paymentStatus,
      transaction_id: transactionId || null,
    };
  }

  /**
   * TODO [AGREEMENT-04] Cancel Rental Agreement
   * Assigned to: THUẬN
   */
  async cancelBooking(
    agreementId: string,
    reason?: string,
    cancelReasonType: CancelReason = 'CUSTOMER_CANCELLED',
    callerUser?: { role?: string; profile?: { id?: string; customer_id?: string } },
  ): Promise<any> {
    const client = this.supabaseService.getClient();
    const { data: agreement } = await client
      .from('rental_agreements')
      .select('*, items:rental_agreement_items(*)')
      .eq('agreement_id', agreementId)
      .single();

    if (!agreement) {
      throw new NotFoundException(`Không tìm thấy hợp đồng thuê '${agreementId}'`);
    }

    this.assertAgreementOwnership(agreement, callerUser);
    const requestedReason: CancelReason =
      callerUser?.role === 'CUSTOMER' ? 'CUSTOMER_CANCELLED' : cancelReasonType;
    // [BE1-18] Quy tắc nhóm (kế hoạch mục 3, câu 5): khách hủy khi đã qua giờ nhận xe thì tính là
    // không đến nhận xe (NO_SHOW), mất cọc. Lỗi công ty (COMPANY_FAULT) vẫn hoàn đủ.
    const pickupPassed =
      agreement.expected_pickup_at && Date.now() >= new Date(agreement.expected_pickup_at).getTime();
    const effectiveCancelReason: CancelReason =
      requestedReason === 'CUSTOMER_CANCELLED' && agreement.status === 'CONFIRMED' && pickupPassed
        ? 'NO_SHOW'
        : requestedReason;

    // Chỉ huỷ được khi khách CHƯA nhận xe. Hợp đồng CHECKED_OUT / INCIDENT_PROCESSING phải
    // đi qua check-in hoặc xử lý sự cố (TERMINATE_TRIP), tránh xe đang ở ngoài bị đặt về AVAILABLE
    // và khách vẫn được hoàn cọc.
    if (!['PENDING_DEPOSIT', 'CONFIRMED'].includes(agreement.status)) {
      throw new BadRequestException(`Không thể hủy hợp đồng ở trạng thái '${agreement.status}'`);
    }
    if ((agreement.items || []).some((item: any) => item.status === 'CHECKED_OUT' || item.actual_pickup_at)) {
      throw new BadRequestException(
        'Không thể hủy hợp đồng khi xe đã được giao cho khách',
      );
    }
    // Hủy do hết hạn giữ chỗ (job định kỳ) chỉ áp dụng cho đơn còn chờ cọc và đã quá hạn.
    // Job đọc danh sách trước rồi mới hủy từng đơn: nếu khách vừa trả cọc (VNPAY / quầy) trong lúc đó,
    // đơn đã CONFIRMED thì không được hủy với lý do DEPOSIT_EXPIRED (lý do này không hoàn cọc).
    const isDepositExpiry = effectiveCancelReason === 'DEPOSIT_EXPIRED';
    if (isDepositExpiry) {
      const expiresAt = agreement.booking_expires_at ? new Date(agreement.booking_expires_at).getTime() : NaN;
      if (agreement.status !== 'PENDING_DEPOSIT' || !(expiresAt <= Date.now())) {
        throw new ConflictException(
          `Hợp đồng '${agreementId}' không còn chờ cọc quá hạn (trạng thái '${agreement.status}'), không hủy do hết hạn giữ chỗ`,
        );
      }
    }

    // Hoàn tiền: tính theo số tiền khách THỰC SỰ đã trả (cọc + tiền thuê, trừ phần đã đảo / đã hoàn).
    // - Lý do được hoàn (khách tự huỷ đúng hạn, lỗi công ty): hoàn toàn bộ.
    // - Lý do mất cọc (NO_SHOW, CUSTOMER_FAULT, PAYMENT_FAILED): giữ lại tiền cọc, vẫn hoàn phần tiền thuê đã trả thêm.
    const refundableReasons: CancelReason[] = ['CUSTOMER_CANCELLED', 'COMPANY_FAULT'];
    const netPaid = await this.computeNetPaidAmount(agreement);
    const depositAmount = Number(agreement.deposit_amount || 0);
    const refundAmount = refundableReasons.includes(effectiveCancelReason)
      ? netPaid
      : Math.max(0, netPaid - depositAmount);
    const forfeitedAmount = Math.max(0, netPaid - refundAmount);

    // Toàn bộ thay đổi ghi trong MỘT transaction: hợp đồng (có điều kiện trạng thái), item, xe, phiếu hoàn tiền
    const ops: WritePlanOp[] = [
      {
        op: 'update',
        table: 'rental_agreements',
        label: 'cancel agreement',
        match: {
          agreement_id: agreementId,
          status: isDepositExpiry ? 'PENDING_DEPOSIT' : { in: ['PENDING_DEPOSIT', 'CONFIRMED'] },
        },
        min_rows: 1,
        values: {
          status: 'CANCELLED',
          cancel_reason: effectiveCancelReason,
          booking_expires_at: null,
          note: reason ? `${agreement.note ? agreement.note + ' | ' : ''}Cancelled: ${reason}` : agreement.note,
        },
      },
    ];

    for (const item of agreement.items || []) {
      ops.push({
        op: 'update',
        table: 'rental_agreement_items',
        match: { item_id: item.item_id },
        values: { status: 'CANCELLED' },
      });
      // Release assigned physical vehicles back to AVAILABLE (chỉ khi xe đang giữ chỗ, không đụng xe đang thuê / bảo dưỡng)
      if (item.vehicle_id) {
        ops.push({
          op: 'update',
          table: 'vehicles',
          match: { vehicle_id: item.vehicle_id, status: { in: ['RESERVED', 'AVAILABLE'] } },
          values: { status: 'AVAILABLE' },
        });
      }
    }

    // BE1-17: chỉ ghi khoản chờ hoàn; quản lý hoàn qua VNPAY hoặc xác nhận hoàn tại quầy thì mới thành SUCCESS
    ops.push(
      ...(await planAgreementRefund(client, refundAmount, {
        agreement_id: agreementId,
        branch_id: agreement.pickup_branch_id,
        reason: `REFUND_REQUIRED: Refund on cancellation (${effectiveCancelReason})`,
      })),
    );

    await applyWritePlan(client, ops);

    // [BE1-23] Lượt dùng mã khuyến mãi được tính khi xác nhận cọc, nên hủy đơn đã cọc (CONFIRMED)
    // thì trả lại lượt. Đơn chưa cọc chưa tính lượt nên không trả. Làm sau khi hủy đã ghi xong.
    if (agreement.status === 'CONFIRMED' && agreement.promotion_id) {
      await this.safeDecrementPromotionUsage(agreement.promotion_id);
    }

    return {
      success: true,
      message:
        forfeitedAmount > 0
          ? `Đã hủy hợp đồng (${effectiveCancelReason}). Mất tiền cọc ${forfeitedAmount} VND, hoàn lại ${refundAmount} VND.`
          : `Đã hủy hợp đồng (${effectiveCancelReason}). Hoàn lại ${refundAmount} VND.`,
      agreement_id: agreementId,
      cancel_reason: effectiveCancelReason,
      refund_amount: refundAmount,
      forfeited_amount: forfeitedAmount,
    };
  }

  /**
   * Số tiền khách đã trả thực tế cho hợp đồng (DEPOSIT + RENTAL_PAYMENT thành công),
   * trừ các giao dịch đã bị đảo (REVERSAL) và các khoản hoàn (REFUND) đã chuyển hoặc đang chờ chuyển.
   * Dữ liệu cũ không có giao dịch: suy ra từ payment_status / remaining_amount.
   */
  private async computeNetPaidAmount(agreement: any): Promise<number> {
    const { data: txs } = await this.supabaseService
      .getClient()
      .from('payment_transactions')
      .select('transaction_id, transaction_type, amount, status, related_transaction_id')
      .eq('agreement_id', agreement.agreement_id)
      .in('status', ['SUCCESS', 'PENDING']);

    // Khoản PENDING chỉ tính với REFUND (tiền đã hứa hoàn, BE1-17); các khoản thu đang chờ thì chưa tính
    const list: any[] = (Array.isArray(txs) ? txs : []).filter(
      (t: any) => t.status === 'SUCCESS' || t.transaction_type === 'REFUND',
    );
    const typeById = new Map<string, string>(list.map((t) => [t.transaction_id, t.transaction_type]));
    let net = 0;
    let hasPayment = false;

    for (const tx of list) {
      const amount = Number(tx.amount || 0);
      if (tx.transaction_type === 'DEPOSIT' || tx.transaction_type === 'RENTAL_PAYMENT') {
        net += amount;
        hasPayment = true;
      } else if (tx.transaction_type === 'REFUND') {
        net -= amount;
      } else if (tx.transaction_type === 'REVERSAL') {
        const originalType = typeById.get(tx.related_transaction_id);
        if (originalType === 'DEPOSIT' || originalType === 'RENTAL_PAYMENT') net -= amount;
        if (originalType === 'REFUND') net += amount;
      }
    }

    if (!hasPayment) {
      if (!['DEPOSITED', 'FULLY_PAID'].includes(agreement.payment_status)) return 0;
      const payable = Number(agreement.total_rental_amount || 0) - Number(agreement.discount_amount || 0);
      const deposit = Number(agreement.deposit_amount || 0);
      net =
        agreement.payment_status === 'FULLY_PAID'
          ? Math.max(deposit, payable)
          : Math.max(deposit, payable - Number(agreement.remaining_amount || 0));
    }

    return Math.max(0, Math.round(net));
  }

  /**
   * [BE1-24] Thời điểm khách bắt đầu giữ chiếc xe hiện tại của hạng mục: lần đổi xe gần nhất
   * (nếu có lịch sử) hoặc lúc giao xe. Bảng lịch sử chưa có (chưa chạy 019) thì lấy lúc giao xe.
   */
  private async findCurrentVehicleSegmentStart(item: any): Promise<string> {
    const fallback = item.actual_pickup_at || new Date().toISOString();
    try {
      const { data, error } = await this.supabaseService
        .getClient()
        .from('rental_item_vehicle_history')
        .select('ended_at')
        .eq('item_id', item.item_id);
      if (error || !Array.isArray(data) || data.length === 0) return fallback;
      const latest = data
        .map((r: any) => new Date(r.ended_at).getTime())
        .filter((t: number) => !isNaN(t))
        .reduce((a: number, b: number) => Math.max(a, b), 0);
      return latest > 0 ? new Date(latest).toISOString() : fallback;
    } catch {
      return fallback;
    }
  }

  /** [BE1-18] Chặn giờ nhận xe ở quá khứ; đơn tại quầy được trễ tối đa 30 phút. */
  private assertPickupNotInPast(pickupMs: number, isWalkIn: boolean): void {
    const tolerance = isWalkIn ? WALK_IN_PICKUP_TOLERANCE_MS : ONLINE_PICKUP_TOLERANCE_MS;
    if (pickupMs < Date.now() - tolerance) {
      throw new BadRequestException('Giờ nhận xe không được ở quá khứ');
    }
  }

  /**
   * [BE1-18] Khách không đến nhận xe: đơn CONFIRMED chưa giao xe nào, đã quá 20:00 (giờ Việt Nam)
   * của ngày nhận xe, hoặc quá 2 giờ sau giờ hẹn nếu muộn hơn, thì hủy với lý do NO_SHOW
   * (mất cọc, vẫn hoàn phần tiền thuê đã trả thêm, khoản hoàn ghi chờ xác nhận như BE1-17).
   */
  async handleNoShows(options?: { nowIso?: string }): Promise<string[]> {
    const client = this.supabaseService.getClient();
    const nowMs = options?.nowIso ? new Date(options.nowIso).getTime() : Date.now();
    const { data, error } = await client
      .from('rental_agreements')
      .select('agreement_id, expected_pickup_at, status, items:rental_agreement_items(status, actual_pickup_at)')
      .eq('status', 'CONFIRMED')
      .lt('expected_pickup_at', new Date(nowMs).toISOString());
    this.throwIfReadError(error, 'danh sách đơn chờ nhận xe');

    const cancelled: string[] = [];
    for (const ag of data || []) {
      const pickupMs = new Date(ag.expected_pickup_at).getTime();
      if (isNaN(pickupMs)) continue;
      const deadlineMs = Math.max(
        this.vietnamDayEndMs(pickupMs),
        pickupMs + NO_SHOW_MIN_WAIT_MS,
      );
      if (nowMs <= deadlineMs) continue;
      if ((ag.items || []).some((it: any) => it.status === 'CHECKED_OUT' || it.actual_pickup_at)) continue;
      try {
        await this.cancelBooking(ag.agreement_id, 'Tự động hủy: khách không đến nhận xe', 'NO_SHOW');
        cancelled.push(ag.agreement_id);
      } catch (err) {
        // Đơn vừa được giao / hủy trong lúc quét: bỏ qua, lần sau xét lại
        if (err instanceof ConflictException || err instanceof BadRequestException) continue;
        throw err;
      }
    }
    return cancelled;
  }

  /**
   * [FR-17 / Section 6.7 & 6.11 / Scenario 12] Evaluate Overdue Agreements (agreed return + grace)
   * and Unrecovered Vehicles (quá `overdue_incident_hours` -> INCIDENT_PROCESSING + hồ sơ sự cố tự tạo, BE1-20)
   *
   * [BE1-10] + [NV-01]
   * - Mốc quá hạn là giờ trả đã hẹn cộng ân hạn chép trong hợp đồng, cùng mốc với phí trễ.
   * - Hàm này KHÔNG ghi nợ LATE_RETURN. Nợ trễ hạn chỉ ghi một lần, lúc nhận xe trả
   *   (VehicleReturnService), nên trễ rồi trả xe không bị ghi nợ hai lần.
   * - Chuyển sự cố ghi trong một transaction, chỉ khi hợp đồng vẫn còn CHECKED_OUT, và chỉ
   *   tạo hồ sơ sự cố cho các xe còn ở ngoài (hạng mục CHECKED_OUT). [BE1-20] Không tự đặt LOST.
   */
  async evaluateOverdueAndIncidents(options?: { nowIso?: string }): Promise<{
    flaggedOverdue: string[];
    incidentAgreements: string[];
  }> {
    const client = this.supabaseService.getClient();
    const nowMs = options?.nowIso ? new Date(options.nowIso).getTime() : Date.now();
    const { overdue_incident_hours: incidentHours } = await this.systemSettingsService.get();

    const { data: activeAgreements, error } = await client
      .from('rental_agreements')
      .select('*, items:rental_agreement_items(*)')
      .eq('status', 'CHECKED_OUT');
    this.throwIfReadError(error, 'danh sách hợp đồng đang thuê');

    const flaggedOverdue: string[] = [];
    const incidentAgreements: string[] = [];

    for (const ag of activeAgreements || []) {
      const deadlineMs = new Date(ag.expected_return_at).getTime() + Number(ag.late_grace_hours ?? 2) * HOUR_MS;
      if (isNaN(deadlineMs) || nowMs <= deadlineMs) {
        continue;
      }

      const overdueHours = (nowMs - deadlineMs) / HOUR_MS;
      if (overdueHours < incidentHours) {
        flaggedOverdue.push(ag.agreement_id);
        continue;
      }

      // [BE1-20] Quy tắc nhóm (kế hoạch mục 3, câu 2): quá hạn đủ số giờ trong cấu hình thì chuyển INCIDENT_PROCESSING
      // và tự tạo hồ sơ sự cố cho từng xe còn ở ngoài, để trang Sự cố có việc để xử lý.
      // Không tự đánh dấu LOST: xe chỉ thành LOST khi nhân viên xử lý sự cố là VEHICLE_LOST.
      const ops: WritePlanOp[] = [
        {
          op: 'update',
          table: 'rental_agreements',
          label: 'flag unrecovered vehicle incident',
          match: { agreement_id: ag.agreement_id, status: 'CHECKED_OUT', ...agreementLock(ag) },
          min_rows: 1,
          values: { status: 'INCIDENT_PROCESSING' },
        },
      ];
      for (const it of ag.items || []) {
        if (it.status === 'CHECKED_OUT') {
          ops.push({
            op: 'insert',
            table: 'incident_reports',
            values: {
              agreement_id: ag.agreement_id,
              item_id: it.item_id,
              vehicle_id: it.vehicle_id || null,
              occurred_at: new Date(deadlineMs + incidentHours * HOUR_MS).toISOString(),
              description: AUTO_OVERDUE_INCIDENT_DESCRIPTION,
              photos: [],
              severity: 'HIGH',
              fault_party: 'CUSTOMER',
              status: 'OPEN',
            },
          });
        }
      }
      ops.push({
        op: 'update',
        table: 'customers',
        match: { customer_id: ag.customer_id },
        values: { is_restricted: true },
      });

      try {
        await applyWritePlan(client, ops);
      } catch (err) {
        // Hợp đồng vừa được trả / xử lý trong lúc quét: bỏ qua, lần quét sau sẽ xét lại
        if (err instanceof ConflictException) continue;
        throw err;
      }
      incidentAgreements.push(ag.agreement_id);
    }

    return { flaggedOverdue, incidentAgreements };
  }

  /** [BE1-18] 20:00 giờ Việt Nam của ngày chứa thời điểm đã cho (khách không đến nhận xe). */
  private vietnamDayEndMs(atMs: number): number {
    const offsetMs = VN_UTC_OFFSET_HOURS * HOUR_MS;
    const vnDate = new Date(atMs + offsetMs).toISOString().slice(0, 10);
    return Date.parse(`${vnDate}T00:00:00Z`) + NO_SHOW_DAY_END_HOUR_VN * HOUR_MS - offsetMs;
  }

  /**
   * [AGREEMENT-01] Booking Creation Permission
   * - CUSTOMER chỉ được đặt cho chính mình, kênh ONLINE (giữ chỗ có hạn + cọc theo cấu hình),
   *   không được Walk-in nhận xe ngay hay tự chọn xe vật lý.
   * - MANAGER/STAFF chỉ được tạo đơn có trạm nhận xe thuộc chi nhánh mình; ADMIN không giới hạn.
   * - Vai trò không xác định bị từ chối.
   */
  private assertCanCreateBooking(dto: CreateBookingDto, user?: BookingCaller): void {
    if (!user) {
      // Lời gọi nội bộ (không qua HTTP)
      return;
    }

    if (user.role && STAFF_ROLES.includes(user.role)) {
      assertBranchAccess(
        user,
        [dto.pickup_branch_id],
        'Bạn chỉ được tạo đơn thuê xe nhận tại chi nhánh mình phụ trách',
      );
      return;
    }

    const ownCustomerId = user.profile?.id ?? user.profile?.customer_id;
    if (user.role !== 'CUSTOMER' || !ownCustomerId || dto.customer_id !== ownCustomerId) {
      throw new ForbiddenException('Bạn chỉ được phép đặt xe cho chính tài khoản của mình');
    }

    const requestsCounterFlow =
      dto.rental_channel === 'WALK_IN' ||
      dto.immediate_checkout === true ||
      (dto.items || []).some((item) => Boolean(item.vehicle_id));
    if (requestsCounterFlow) {
      throw new ForbiddenException(
        'Đặt xe Walk-in nhận ngay hoặc chọn xe vật lý chỉ dành cho nhân viên tại quầy',
      );
    }
  }

  /**
   * [BE1-08] Customer Ownership Scope
   * Staff (ADMIN/MANAGER/STAFF) được xem mọi hợp đồng.
   * CUSTOMER chỉ được xem/thao tác hợp đồng thuộc customer_id của chính mình.
   */
  resolveCustomerScope(
    user?: { role?: string; profile?: { id?: string; customer_id?: string } },
    requestedCustomerId?: string,
  ): string | undefined {
    if (!user || user.role !== 'CUSTOMER') {
      return requestedCustomerId;
    }

    const ownCustomerId = user.profile?.id ?? user.profile?.customer_id;
    if (!ownCustomerId || (requestedCustomerId && requestedCustomerId !== ownCustomerId)) {
      throw new ForbiddenException('Bạn chỉ được phép truy cập hợp đồng thuê xe của chính mình');
    }
    return ownCustomerId;
  }

  /** [FIX-07] Đơn phải có thật, và người gọi là chủ đơn hoặc nhân viên của trạm nhận / trả. */
  async assertCanAccessAgreement(
    agreementId: string,
    user: { role?: string; profile?: { id?: string; customer_id?: string } } | undefined,
  ): Promise<void> {
    if (!user) {
      throw new ForbiddenException('Cần đăng nhập để kiểm tra chỗ trống cho đơn đang sửa');
    }
    const { data: agreement } = await this.supabaseService
      .getClient()
      .from('rental_agreements')
      .select('agreement_id, customer_id, pickup_branch_id, return_branch_id')
      .eq('agreement_id', agreementId)
      .single();
    if (!agreement) {
      throw new NotFoundException(`Không tìm thấy hợp đồng thuê '${agreementId}'`);
    }
    this.assertAgreementOwnership(agreement, user);
  }

  private assertAgreementOwnership(
    agreement: {
      customer_id?: string | null;
      pickup_branch_id?: string | null;
      return_branch_id?: string | null;
    },
    user?: {
      role?: string;
      branch_id?: string | null;
      profile?: { id?: string; customer_id?: string; branchId?: string | null; branch_id?: string | null };
    },
  ): void {
    if (!user) {
      return;
    }
    if (user.role === 'CUSTOMER') {
      const ownCustomerId = user.profile?.id ?? user.profile?.customer_id;
      if (!ownCustomerId || agreement.customer_id !== ownCustomerId) {
        throw new ForbiddenException('Bạn chỉ được phép truy cập hợp đồng thuê xe của chính mình');
      }
      return;
    }
    assertBranchAccess(
      user,
      [agreement.pickup_branch_id, agreement.return_branch_id],
      'Bạn không có quyền truy cập hoặc thao tác trên hợp đồng thuộc chi nhánh khác',
    );
  }

  /**
   * TODO [AGREEMENT-05] Query Agreements with Filters
   * Assigned to: THUẬN
   */
  async findAll(
    query: QueryAgreementDto,
    user?: {
      role?: string;
      branch_id?: string | null;
      profile?: { id?: string; customer_id?: string; branchId?: string | null; branch_id?: string | null };
    },
  ): Promise<any[]> {
    const scopedCustomerId = this.resolveCustomerScope(user, query.customerId);
    const scopedBranchId = getRestrictedBranchId(user);

    if (
      scopedBranchId &&
      ((query.pickupBranchId &&
        query.pickupBranchId !== scopedBranchId &&
        query.returnBranchId !== scopedBranchId) ||
        (query.returnBranchId &&
          query.returnBranchId !== scopedBranchId &&
          query.pickupBranchId !== scopedBranchId))
    ) {
      throw new ForbiddenException('Bạn không có quyền truy cập danh sách hợp đồng của chi nhánh khác');
    }

    const client = this.supabaseService.getClient();
    let req = client
      .from('rental_agreements')
      .select(
        '*, items:rental_agreement_items(*, model:vehicle_models(*), vehicle:vehicles(*)), customer:customers(*), pickup_branch:branches!pickup_branch_id(*), return_branch:branches!return_branch_id(*)',
      );

    if (scopedCustomerId) {
      req = req.eq('customer_id', scopedCustomerId);
    }
    if (query.pickupBranchId) {
      req = req.eq('pickup_branch_id', query.pickupBranchId);
    }
    if (query.returnBranchId) {
      req = req.eq('return_branch_id', query.returnBranchId);
    }
    if (query.status) {
      req = req.eq('status', query.status);
    }
    if (query.paymentStatus) {
      req = req.eq('payment_status', query.paymentStatus);
    }

    const { data, error } = await req.order('created_at', { ascending: false });
    if (error) {
      throw new BadRequestException(error.message);
    }

    let rows = data || [];
    if (scopedBranchId) {
      rows = rows.filter(
        (ag: any) =>
          ag.pickup_branch_id === scopedBranchId || ag.return_branch_id === scopedBranchId,
      );
    }
    return rows;
  }

  /**
   * TODO [AGREEMENT-06] Get Single Agreement Detailed View
   * Assigned to: THUẬN
   */
  async findOne(
    agreementId: string,
    user?: { role?: string; profile?: { id?: string; customer_id?: string } },
  ): Promise<any> {
    const client = this.supabaseService.getClient();
    const { data, error } = await client
      .from('rental_agreements')
      .select(
        '*, items:rental_agreement_items(*, model:vehicle_models(*), vehicle:vehicles(*)), customer:customers(*), pickup_branch:branches!pickup_branch_id(*), return_branch:branches!return_branch_id(*)',
      )
      .eq('agreement_id', agreementId)
      .single();

    if (error || !data) {
      throw new NotFoundException(`Không tìm thấy hợp đồng thuê '${agreementId}'`);
    }
    this.assertAgreementOwnership(data, user);
    return { ...data, refunds: await this.findRefunds(agreementId) };
  }

  /** [NV-03] Khoản chờ hoàn và đã hoàn của đơn, cũ trước. Chỉ trả phần khách được xem. */
  private async findRefunds(agreementId: string): Promise<AgreementRefund[]> {
    const { data, error } = await this.supabaseService
      .getClient()
      .from('payment_transactions')
      .select('*')
      .eq('agreement_id', agreementId);
    if (error) {
      throw new BadRequestException(`Không thể lấy các khoản hoàn của hợp đồng: ${error.message}`);
    }

    const transactions: any[] = data || [];
    const reversedIds = new Set(
      transactions.filter((t) => t.transaction_type === 'REVERSAL').map((t) => t.related_transaction_id),
    );
    return transactions
      .filter(
        (t) =>
          t.transaction_type === 'REFUND' &&
          ['PENDING', 'SUCCESS'].includes(t.status) &&
          !reversedIds.has(t.transaction_id),
      )
      .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime())
      .map((t) => ({
        transaction_id: t.transaction_id,
        amount: Number(t.amount),
        payment_method: t.payment_method,
        status: t.status,
      }));
  }
}
