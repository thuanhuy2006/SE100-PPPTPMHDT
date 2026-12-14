import {
  Injectable,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  NotImplementedException,
} from '@nestjs/common';
import {
  AvailabilityCheckResponse,
  CancelReason,
  AlternativeSuggestion,
} from '@shared/types';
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
import {
  ScheduleInterval,
  UnassignedBookingDemand,
  calculateModelSlotAvailability,
  validateCustomerLegalAndLicenseEligibility,
  selectBestPromotion,
  evaluateSinglePromotion,
  computeModificationDeposit,
} from './rental-domain.engine';
import {
  assertBranchAccess,
  BranchScopedUser,
  getRestrictedBranchId,
} from '../../core/auth/branch-scope.helper';

const DAY_MS = 86_400_000;
const STAFF_ROLES = ['ADMIN', 'MANAGER', 'STAFF'];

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
 * 2. 15-Minute Expiration: New online bookings start at `PENDING_DEPOSIT` with
 *    `booking_expires_at = now() + 15 minutes`.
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
  ) {}

  private async loadSchedulingSnapshot(excludeAgreementId?: string): Promise<{
    vehicles: any[];
    intervals: ScheduleInterval[];
    unassignedDemands: UnassignedBookingDemand[];
    models: any[];
    branches: any[];
  }> {
    const client = this.supabaseService.getClient();
    const nowIso = new Date().toISOString();

    const [vehiclesRes, agreementsRes, transfersRes, modelsRes, branchesRes] = await Promise.all([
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
        if (item.status === 'CANCELLED') {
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
            buffer_days: ag.buffer_days ?? 1,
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

    return { vehicles, intervals, unassignedDemands, models, branches };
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
      bufferDays?: number;
      includeAlternatives?: boolean;
    },
  ): Promise<AvailabilityCheckResponse> {
    if (!branchId || !modelId || !pickupAt || !returnAt) {
      throw new BadRequestException('branchId, modelId, pickupAt, and returnAt are required');
    }
    const pickupMs = new Date(pickupAt).getTime();
    const returnMs = new Date(returnAt).getTime();
    if (isNaN(pickupMs) || isNaN(returnMs) || returnMs <= pickupMs) {
      throw new BadRequestException('expected_return_at must be strictly after expected_pickup_at');
    }

    const bufferDays = options?.bufferDays ?? 1;
    const snapshot = await this.loadSchedulingSnapshot(options?.excludeAgreementId);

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
      const peerCheck = await this.customersService.checkEligibility(customerId);
      if (!peerCheck.eligible) {
        throw new BadRequestException(peerCheck.reason || 'Customer is not eligible to rent');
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
      throw new NotFoundException(`Customer '${customerId}' not found`);
    }

    const check = validateCustomerLegalAndLicenseEligibility({
      customer: custRes.data,
      unpaidDebts: debtsRes.data || [],
      models,
      pickupAt,
      returnAt,
    });

    if (!check.eligible) {
      throw new BadRequestException(check.reason || 'Customer is not eligible to rent');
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
      throw new BadRequestException(err.message || 'Invalid promotion code');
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
      await client
        .from('promotions')
        .update({ used_count: newCount, status: newStatus })
        .eq('promotion_id', promotionId);
    }
  }

  /**
   * TODO [AGREEMENT-01] Create Booking & Initialize Agreement
   * Assigned to: THUẬN
   */
  async createBooking(dto: CreateBookingDto, callerUser?: BookingCaller): Promise<any> {
    if (!dto.items || dto.items.length === 0) {
      throw new BadRequestException('At least one vehicle item is required to create a booking');
    }

    this.assertCanCreateBooking(dto, callerUser);

    const pickupMs = new Date(dto.expected_pickup_at).getTime();
    const returnMs = new Date(dto.expected_return_at).getTime();
    if (isNaN(pickupMs) || isNaN(returnMs) || returnMs <= pickupMs) {
      throw new BadRequestException('expected_return_at must be strictly after expected_pickup_at');
    }

    const rentalDays = Math.max(1, Math.ceil((returnMs - pickupMs) / DAY_MS));
    const bufferDays = dto.buffer_days ?? 1;
    const client = this.supabaseService.getClient();

    // Group requested quantities by model_id
    const modelCounts = new Map<string, number>();
    for (const item of dto.items) {
      modelCounts.set(item.model_id, (modelCounts.get(item.model_id) || 0) + 1);
    }
    const requestedModelIds = Array.from(modelCounts.keys());

    // Fetch models metadata
    const { data: models } = await client
      .from('vehicle_models')
      .select('*')
      .in('model_id', requestedModelIds);

    const modelMap = new Map<string, any>();
    for (const m of models || []) {
      modelMap.set(m.model_id, m);
    }
    for (const modelId of requestedModelIds) {
      if (!modelMap.has(modelId)) {
        throw new NotFoundException(`Vehicle model '${modelId}' not found`);
      }
    }

    // 1. Validate customer credit, age, license expiry, and 2025 A1/A displacement rules
    await this.verifyCustomerAndModelsEligibility(
      dto.customer_id,
       Array.from(modelMap.values()),
      dto.expected_pickup_at,
      dto.expected_return_at,
    );

    // 2. Check model availability at pickup branch
    for (const [modelId, qty] of modelCounts.entries()) {
      const avail = await this.checkModelAvailability(
        dto.pickup_branch_id,
        modelId,
        dto.expected_pickup_at,
        dto.expected_return_at,
        qty,
        { bufferDays, includeAlternatives: true },
      );
      if (!avail.available) {
        throw new ConflictException({
          message: `Insufficient available vehicles for model '${modelMap.get(modelId)?.model_name || modelId}' (requested ${qty}, remaining ${avail.remainingSlots})`,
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

    const depositAmount = isImmediateWalkIn ? 0 : Math.round(netAmount * 0.3);
    const remainingAmount = netAmount - depositAmount;
    const bookingExpiresAt = isImmediateWalkIn
      ? null
      : new Date(Date.now() + 15 * 60 * 1000).toISOString();
    const initialStatus = isImmediateWalkIn ? 'CONFIRMED' : 'PENDING_DEPOSIT';

    // 4. Persist agreement
    const { data: createdAgreement, error: agError } = await client
      .from('rental_agreements')
      .insert({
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
        note: dto.note || null,
      })
      .select('*')
      .single();

    if (agError || !createdAgreement) {
      throw new BadRequestException(agError?.message || 'Failed to create rental agreement');
    }

    // 5. Persist items (and assign vehicle immediately if provided for Walk-in)
    const defaultAccessories = [
      { name: 'Mũ bảo hiểm', quantity: 2 },
      { name: 'Áo mưa', quantity: 1 },
      { name: 'Giá đỡ điện thoại', quantity: 1 },
    ];
    const perItemDiscount = Math.floor(discountAmount / dto.items.length);

    const itemsPayload = dto.items.map((item, idx) => {
      const model = modelMap.get(item.model_id);
      return {
        agreement_id: createdAgreement.agreement_id,
        model_id: item.model_id,
        vehicle_id: null,
        daily_price: Number(model.daily_rent_price),
        rental_days: rentalDays,
        discount_amount:
          idx === 0
            ? discountAmount - perItemDiscount * (dto.items.length - 1)
            : perItemDiscount,
        accessories: item.accessories || defaultAccessories,
        status: 'RESERVED',
        penalty_amount: 0,
      };
    });

    const { data: createdItems } = await client
      .from('rental_agreement_items')
      .insert(itemsPayload)
      .select('*');

    if (createdItems && createdItems.length > 0) {
      for (let i = 0; i < dto.items.length; i++) {
        const requestedVehicleId = dto.items[i].vehicle_id;
        if (requestedVehicleId && createdItems[i]) {
          await this.assignPhysicalVehicle(
            {
              item_id: createdItems[i].item_id,
              vehicle_id: requestedVehicleId,
            },
            callerUser,
          );
        }
      }
    }

    if (isImmediateWalkIn && promoResult.promotion_id) {
      await this.safeIncrementPromotionUsage(promoResult.promotion_id);
    }

    return {
      message: isImmediateWalkIn
        ? 'Walk-in rental agreement created and ready for checkout'
        : 'Booking created successfully. Please complete the 30% deposit within 15 minutes.',
      agreement_id: createdAgreement.agreement_id,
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
   * [FR-08 / Section 6.6] Modify Booking Before Pickup Date
   */
  async modifyBooking(
    agreementId: string,
    dto: ModifyBookingDto,
    callerUser?: { role?: string; profile?: { id?: string; customer_id?: string } },
  ): Promise<any> {
    const client = this.supabaseService.getClient();
    const { data: agreement } = await client
      .from('rental_agreements')
      .select('*, items:rental_agreement_items(*)')
      .eq('agreement_id', agreementId)
      .single();

    if (!agreement) {
      throw new NotFoundException(`Rental agreement '${agreementId}' not found`);
    }

    this.assertAgreementOwnership(agreement, callerUser);

    if (!['PENDING_DEPOSIT', 'CONFIRMED'].includes(agreement.status)) {
      throw new BadRequestException(
        `Cannot modify booking in status '${agreement.status}'. Only PENDING_DEPOSIT or CONFIRMED bookings can be modified.`,
      );
    }

    const newPickupBranchId = dto.pickup_branch_id || agreement.pickup_branch_id;
    const newReturnBranchId = dto.return_branch_id || agreement.return_branch_id;
    const newPickupAt = dto.expected_pickup_at || agreement.expected_pickup_at;
    const newReturnAt = dto.expected_return_at || agreement.expected_return_at;

    const pickupMs = new Date(newPickupAt).getTime();
    const returnMs = new Date(newReturnAt).getTime();
    if (isNaN(pickupMs) || isNaN(returnMs) || returnMs <= pickupMs) {
      throw new BadRequestException('expected_return_at must be strictly after expected_pickup_at');
    }

    const rentalDays = Math.max(1, Math.ceil((returnMs - pickupMs) / DAY_MS));
    const bufferDays = agreement.buffer_days ?? 1;

    const targetItems: { model_id: string; accessories?: any[] }[] =
      dto.items && dto.items.length > 0
        ? dto.items
        : (agreement.items || []).map((it: any) => ({
            model_id: it.model_id,
            accessories: it.accessories,
          }));

    const modelCounts = new Map<string, number>();
    for (const item of targetItems) {
      modelCounts.set(item.model_id, (modelCounts.get(item.model_id) || 0) + 1);
    }
    const requestedModelIds = Array.from(modelCounts.keys());

    const { data: models } = await client
      .from('vehicle_models')
      .select('*')
      .in('model_id', requestedModelIds);

    const modelMap = new Map<string, any>();
    for (const m of models || []) {
      modelMap.set(m.model_id, m);
    }

    // Verify customer license class eligibility against updated models & dates
    await this.verifyCustomerAndModelsEligibility(
      agreement.customer_id,
      Array.from(modelMap.values()),
      newPickupAt,
      newReturnAt,
    );

    // Check slot availability excluding THIS agreementId so it doesn't block itself
    for (const [modelId, qty] of modelCounts.entries()) {
      const avail = await this.checkModelAvailability(
        newPickupBranchId,
        modelId,
        newPickupAt,
        newReturnAt,
        qty,
        { excludeAgreementId: agreementId, bufferDays },
      );
      if (!avail.available) {
        throw new ConflictException(
          `Insufficient available slots to modify booking for model '${modelMap.get(modelId)?.model_name || modelId}'`,
        );
      }
    }

    let newTotalRentalAmount = 0;
    for (const item of targetItems) {
      const model = modelMap.get(item.model_id);
      newTotalRentalAmount += Number(model.daily_rent_price) * rentalDays;
    }

    const promoResult = await this.calculatePromotionDiscount({
      promotionCode: dto.promotion_code,
      existingPromotionId: agreement.promotion_id,
      totalRentalAmount: newTotalRentalAmount,
      rentalDays,
      branchId: newPickupBranchId,
      modelIds: requestedModelIds,
    });

    const oldNetAmount = Math.max(
      0,
      Number(agreement.total_rental_amount) - Number(agreement.discount_amount || 0),
    );
    const newNetAmount = Math.max(0, newTotalRentalAmount - promoResult.discount_amount);
    const paidDeposit =
      agreement.payment_status === 'DEPOSITED' || agreement.payment_status === 'FULLY_PAID'
        ? Number(agreement.deposit_amount || 0)
        : 0;

    const depositCalc = computeModificationDeposit({
      oldNetAmount,
      newNetAmount,
      paidDeposit,
      depositRate: 0.3,
    });

    await client
      .from('rental_agreements')
      .update({
        pickup_branch_id: newPickupBranchId,
        return_branch_id: newReturnBranchId,
        promotion_id: promoResult.promotion_id,
        expected_pickup_at: newPickupAt,
        expected_return_at: newReturnAt,
        total_rental_amount: newTotalRentalAmount,
        discount_amount: promoResult.discount_amount,
        deposit_amount: depositCalc.deposit_amount,
        remaining_amount: depositCalc.remaining_amount,
        note: dto.note ?? agreement.note,
      })
      .eq('agreement_id', agreementId);

    // Update or replace agreement items
    if (dto.items && dto.items.length > 0) {
      for (const oldItem of agreement.items || []) {
        if (oldItem.vehicle_id) {
          await client
            .from('vehicles')
            .update({ status: 'AVAILABLE' })
            .eq('vehicle_id', oldItem.vehicle_id);
        }
      }
      await client.from('rental_agreement_items').delete().eq('agreement_id', agreementId);

      const perItemDiscount = Math.floor(promoResult.discount_amount / targetItems.length);
      const newItemsPayload = targetItems.map((it, idx) => ({
        agreement_id: agreementId,
        model_id: it.model_id,
        vehicle_id: null,
        daily_price: Number(modelMap.get(it.model_id).daily_rent_price),
        rental_days: rentalDays,
        discount_amount:
          idx === 0
            ? promoResult.discount_amount - perItemDiscount * (targetItems.length - 1)
            : perItemDiscount,
        accessories: it.accessories,
        status: 'RESERVED',
        penalty_amount: 0,
      }));
      await client.from('rental_agreement_items').insert(newItemsPayload);
    } else {
      for (const oldItem of agreement.items || []) {
        await client
          .from('rental_agreement_items')
          .update({ rental_days: rentalDays })
          .eq('item_id', oldItem.item_id);
      }
    }

    return {
      message: 'Booking modified successfully',
      agreement_id: agreementId,
      total_rental_amount: newTotalRentalAmount,
      discount_amount: promoResult.discount_amount,
      deposit_amount: depositCalc.deposit_amount,
      additional_deposit_required: depositCalc.additional_deposit_required,
      remaining_amount: depositCalc.remaining_amount,
    };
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
      throw new NotFoundException(`Agreement item '${dto.item_id}' not found`);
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
        'Can only assign a vehicle when agreement is in CONFIRMED or PENDING_DEPOSIT status',
      );
    }

    assertBranchAccess(
      callerUser,
      [agreement.pickup_branch_id],
      'Bạn không có quyền gán xe cho hợp đồng của chi nhánh khác',
    );

    const { data: vehicle } = await client
      .from('vehicles')
      .select('*')
      .eq('vehicle_id', dto.vehicle_id)
      .single();

    if (!vehicle) {
      throw new NotFoundException(`Vehicle '${dto.vehicle_id}' not found`);
    }

    if (vehicle.model_id !== item.model_id) {
      throw new BadRequestException(
        `Vehicle model mismatch: expected '${item.model_id}', got '${vehicle.model_id}'`,
      );
    }

    if (vehicle.current_branch_id !== agreement.pickup_branch_id) {
      throw new BadRequestException(
        'Vehicle is not currently located at the agreement pickup branch',
      );
    }

    if (vehicle.status !== 'AVAILABLE') {
      throw new BadRequestException(
        `Vehicle '${vehicle.license_plate}' is not AVAILABLE (current status: '${vehicle.status}')`,
      );
    }

    // Verify mandatory civil liability insurance covers expected_return_at
    if (vehicle.insurance_expiry_date) {
      const expiryMs = new Date(`${vehicle.insurance_expiry_date.slice(0, 10)}T23:59:59Z`).getTime();
      const returnMs = new Date(agreement.expected_return_at).getTime();
      if (expiryMs <= returnMs) {
        throw new BadRequestException(
          `Vehicle '${vehicle.license_plate}' mandatory civil liability insurance expires before the expected return date`,
        );
      }
    }

    // Release previously assigned vehicle if re-assigning
    if (item.vehicle_id && item.vehicle_id !== dto.vehicle_id) {
      await client
        .from('vehicles')
        .update({ status: 'AVAILABLE' })
        .eq('vehicle_id', item.vehicle_id);
    }

    await client
      .from('rental_agreement_items')
      .update({ vehicle_id: dto.vehicle_id })
      .eq('item_id', dto.item_id);

    await client
      .from('vehicles')
      .update({ status: 'RESERVED' })
      .eq('vehicle_id', dto.vehicle_id);

    return {
      success: true,
      message: `Assigned vehicle '${vehicle.license_plate}' to item '${dto.item_id}'`,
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

  /**
   * Kiểm tra điều kiện đổi xe và trả về các bước ghi (chưa ghi gì).
   * swapVehicle() chạy chúng ngay; xử lý sự cố (SWAP_VEHICLE) gộp chúng vào cùng
   * một transaction với việc đóng sự cố và ghi công nợ.
   */
  async prepareSwapVehicle(
    agreementId: string,
    dto: SwapVehicleDto,
    callerUser?: BranchScopedUser,
  ): Promise<{ ops: WritePlanOp[]; result: any }> {
    const client = this.supabaseService.getClient();

    const { data: agreement } = await client
      .from('rental_agreements')
      .select('*, items:rental_agreement_items(*)')
      .eq('agreement_id', agreementId)
      .single();

    if (!agreement) {
      throw new NotFoundException(`Rental agreement '${agreementId}' not found`);
    }

    assertBranchAccess(
      callerUser,
      [agreement.pickup_branch_id, agreement.return_branch_id],
      'Bạn không có quyền đổi xe cho hợp đồng thuộc chi nhánh khác',
    );

    if (!['CONFIRMED', 'CHECKED_OUT', 'INCIDENT_PROCESSING'].includes(agreement.status)) {
      throw new BadRequestException(`Cannot swap vehicle for agreement in status '${agreement.status}'`);
    }

    const item = (agreement.items || []).find((i: any) => i.item_id === dto.item_id);
    if (!item) {
      throw new NotFoundException(`Agreement item '${dto.item_id}' not found on agreement '${agreementId}'`);
    }

    const { data: newVehicle } = await client
      .from('vehicles')
      .select('*')
      .eq('vehicle_id', dto.new_vehicle_id)
      .single();

    if (!newVehicle) {
      throw new NotFoundException(`Replacement vehicle '${dto.new_vehicle_id}' not found`);
    }

    if (newVehicle.status !== 'AVAILABLE') {
      throw new BadRequestException(`Replacement vehicle '${newVehicle.license_plate}' is not AVAILABLE`);
    }

    const { data: newModel } = await client
      .from('vehicle_models')
      .select('*')
      .eq('model_id', newVehicle.model_id)
      .single();

    if (!newModel || Number(newModel.daily_rent_price) < Number(item.daily_price)) {
      throw new BadRequestException(
        'Replacement vehicle must belong to the same model or an equivalent/higher pricing tier',
      );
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
        match: { item_id: dto.item_id, agreement_id: agreementId },
        min_rows: 1,
        values: { vehicle_id: dto.new_vehicle_id, model_id: newVehicle.model_id },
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

    if (agreement.status === 'INCIDENT_PROCESSING') {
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
        message: 'Vehicle swapped successfully without increasing rental price',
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
      .select('*, items:rental_agreement_items(*)')
      .eq('agreement_id', agreementId)
      .single();

    if (!agreement) {
      throw new NotFoundException(`Rental agreement '${agreementId}' not found`);
    }

    this.assertAgreementOwnership(agreement, callerUser);

    if (agreement.status !== 'CHECKED_OUT') {
      throw new BadRequestException('Only active (CHECKED_OUT) agreements can be extended');
    }

    const oldReturnMs = new Date(agreement.expected_return_at).getTime();
    const newReturnMs = new Date(dto.new_expected_return_at).getTime();
    if (isNaN(newReturnMs) || newReturnMs <= oldReturnMs) {
      throw new BadRequestException('new_expected_return_at must be strictly after current expected_return_at');
    }

    const extraDays = Math.max(1, Math.ceil((newReturnMs - oldReturnMs) / DAY_MS));
    const items = agreement.items || [];

    // Check insurance and maintenance ODO thresholds on every currently rented vehicle
    for (const item of items) {
      if (!item.vehicle_id) continue;
      const { data: vehicle } = await client
        .from('vehicles')
        .select('*')
        .eq('vehicle_id', item.vehicle_id)
        .single();

      if (vehicle) {
        if (vehicle.insurance_expiry_date) {
          const expiryMs = new Date(`${vehicle.insurance_expiry_date.slice(0, 10)}T23:59:59Z`).getTime();
          if (expiryMs <= newReturnMs) {
            throw new ConflictException(
              `Vehicle '${vehicle.license_plate}' mandatory insurance expires before the requested extension date. Please return to a branch to swap vehicles.`,
            );
          }
        }

        const intervalKm = vehicle.maintenance_interval_km ?? 2000;
        const lastOdo = vehicle.last_maintenance_odo ?? 0;
        if (intervalKm > 0 && Number(vehicle.odometer || 0) >= lastOdo + intervalKm) {
          throw new ConflictException(
            `Vehicle '${vehicle.license_plate}' has reached its mandatory maintenance ODO threshold (${vehicle.odometer} km). Please return to a branch to swap vehicles.`,
          );
        }
      }
    }

    let additionalRentalAmount = 0;
    for (const item of items) {
      additionalRentalAmount += Number(item.daily_price) * extraDays;
      await client
        .from('rental_agreement_items')
        .update({ rental_days: Number(item.rental_days) + extraDays })
        .eq('item_id', item.item_id);
    }

    const newTotalRentalAmount = Number(agreement.total_rental_amount) + additionalRentalAmount;
    const newRemainingAmount = Number(agreement.remaining_amount) + additionalRentalAmount;

    await client
      .from('rental_agreements')
      .update({
        expected_return_at: dto.new_expected_return_at,
        total_rental_amount: newTotalRentalAmount,
        remaining_amount: newRemainingAmount,
        payment_status: newRemainingAmount > 0 ? 'DEPOSITED' : agreement.payment_status,
        note: dto.note || agreement.note,
      })
      .eq('agreement_id', agreementId);

    // Check if extending causes an upcoming slot shortage at return_branch_id (Scenario 3 & 10 warning)
    let shortageWarning = false;
    const bufferDays = agreement.buffer_days ?? 1;
    const warningWindowEndIso = new Date(newReturnMs + (bufferDays + 2) * DAY_MS).toISOString();

    for (const item of items) {
      const avail = await this.checkModelAvailability(
        agreement.return_branch_id,
        item.model_id,
        agreement.expected_return_at,
        warningWindowEndIso,
        1,
        { bufferDays, includeAlternatives: false },
      );
      if (!avail.available) {
        shortageWarning = true;
        break;
      }
    }

    return {
      success: true,
      message: shortageWarning
        ? 'Rental extended. WARNING: Extension causes an upcoming slot shortage at branch — manager notified for rebalancing.'
        : 'Rental extended successfully',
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
      throw new NotFoundException(`Rental agreement '${agreementId}' not found`);
    }

    assertBranchAccess(
      callerUser,
      [agreement.pickup_branch_id],
      'Bạn không có quyền xác nhận cọc cho hợp đồng của chi nhánh khác',
    );

    if (agreement.status !== 'PENDING_DEPOSIT') {
      throw new BadRequestException(
        `Cannot confirm deposit for agreement in status '${agreement.status}'`,
      );
    }

    await client
      .from('rental_agreements')
      .update({
        status: 'CONFIRMED',
        payment_status: 'DEPOSITED',
        booking_expires_at: null,
      })
      .eq('agreement_id', agreementId);

    if (agreement.promotion_id) {
      await this.safeIncrementPromotionUsage(agreement.promotion_id);
    }

    return {
      success: true,
      message: 'Deposit confirmed and booking locked',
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
      throw new NotFoundException(`Rental agreement '${agreementId}' not found`);
    }

    const newRemaining = Math.max(0, Number(agreement.remaining_amount) - Number(amount));
    const paymentStatus = newRemaining === 0 ? 'FULLY_PAID' : 'DEPOSITED';

    await client
      .from('rental_agreements')
      .update({
        remaining_amount: newRemaining,
        payment_status: paymentStatus,
      })
      .eq('agreement_id', agreementId);

    return {
      success: true,
      message: 'Rental payment recorded',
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
      throw new NotFoundException(`Rental agreement '${agreementId}' not found`);
    }

    this.assertAgreementOwnership(agreement, callerUser);
    const effectiveCancelReason: CancelReason =
      callerUser?.role === 'CUSTOMER' ? 'CUSTOMER_CANCELLED' : cancelReasonType;

    // Chỉ huỷ được khi khách CHƯA nhận xe. Hợp đồng CHECKED_OUT / INCIDENT_PROCESSING phải
    // đi qua check-in hoặc xử lý sự cố (TERMINATE_TRIP), tránh xe đang ở ngoài bị đặt về AVAILABLE
    // và khách vẫn được hoàn cọc.
    if (!['PENDING_DEPOSIT', 'CONFIRMED'].includes(agreement.status)) {
      throw new BadRequestException(`Cannot cancel an agreement in '${agreement.status}' status`);
    }
    if ((agreement.items || []).some((item: any) => item.status === 'CHECKED_OUT' || item.actual_pickup_at)) {
      throw new BadRequestException(
        'Cannot cancel an agreement whose vehicle has already been handed over to the customer',
      );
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
        match: { agreement_id: agreementId, status: { in: ['PENDING_DEPOSIT', 'CONFIRMED'] } },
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

    if (refundAmount > 0) {
      ops.push({
        op: 'insert',
        table: 'payment_transactions',
        values: {
          agreement_id: agreementId,
          branch_id: agreement.pickup_branch_id,
          transaction_type: 'REFUND',
          payment_method: 'BANK_TRANSFER',
          amount: refundAmount,
          status: 'SUCCESS',
          reason: `Refund on cancellation (${effectiveCancelReason})`,
        },
      });
    }

    await applyWritePlan(client, ops);

    return {
      success: true,
      message:
        forfeitedAmount > 0
          ? `Agreement cancelled (${effectiveCancelReason}). Deposit (${forfeitedAmount} VND) forfeited, ${refundAmount} VND refunded.`
          : `Agreement cancelled (${effectiveCancelReason}). ${refundAmount} VND refunded.`,
      agreement_id: agreementId,
      cancel_reason: effectiveCancelReason,
      refund_amount: refundAmount,
      forfeited_amount: forfeitedAmount,
    };
  }

  /**
   * Số tiền khách đã trả thực tế cho hợp đồng (DEPOSIT + RENTAL_PAYMENT thành công),
   * trừ các giao dịch đã bị đảo (REVERSAL) và các khoản đã hoàn (REFUND).
   * Dữ liệu cũ không có giao dịch: suy ra từ payment_status / remaining_amount.
   */
  private async computeNetPaidAmount(agreement: any): Promise<number> {
    const { data: txs } = await this.supabaseService
      .getClient()
      .from('payment_transactions')
      .select('transaction_id, transaction_type, amount, status, related_transaction_id')
      .eq('agreement_id', agreement.agreement_id)
      .eq('status', 'SUCCESS');

    const list: any[] = Array.isArray(txs) ? txs : [];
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
   * [FR-17 / Section 6.7 & 6.11 / Scenario 12] Evaluate Overdue Agreements (Past 20:00 + Grace)
   * and Unrecovered Vehicles (>24h -> INCIDENT_PROCESSING & Vehicle LOST)
   */
  async evaluateOverdueAndIncidents(options?: {
    nowIso?: string;
    standardReturnHour?: number;
    graceHours?: number;
    lostThresholdHours?: number;
  }): Promise<{
    flaggedOverdue: string[];
    incidentAgreements: string[];
  }> {
    const client = this.supabaseService.getClient();
    const nowMs = options?.nowIso ? new Date(options.nowIso).getTime() : Date.now();
    const standardReturnHour = options?.standardReturnHour ?? 20;
    const graceHours = options?.graceHours ?? 2;
    const lostThresholdHours = options?.lostThresholdHours ?? 24;

    const { data: activeAgreements } = await client
      .from('rental_agreements')
      .select('*, items:rental_agreement_items(*)')
      .eq('status', 'CHECKED_OUT');

    const flaggedOverdue: string[] = [];
    const incidentAgreements: string[] = [];

    for (const ag of activeAgreements || []) {
      const returnDateStr = String(ag.expected_return_at).slice(0, 10);
      const standardDeadlineMs =
        new Date(`${returnDateStr}T${String(standardReturnHour).padStart(2, '0')}:00:00Z`).getTime() +
        graceHours * 3_600_000;

      if (nowMs <= standardDeadlineMs) {
        continue;
      }

      const overdueHours = (nowMs - standardDeadlineMs) / 3_600_000;
      const lateDays = Math.max(1, Math.ceil(overdueHours / 24));
      const items = ag.items || [];
      const dailySum = items.reduce((sum: number, it: any) => sum + Number(it.daily_price || 0), 0);
      const overdueFee = dailySum * lateDays;

      if (overdueHours >= lostThresholdHours) {
        // Transition to INCIDENT_PROCESSING and mark vehicles as LOST (Scenario 12)
        await client
          .from('rental_agreements')
          .update({
            status: 'INCIDENT_PROCESSING',
          })
          .eq('agreement_id', ag.agreement_id);

        for (const it of items) {
          if (it.vehicle_id) {
            await client
              .from('vehicles')
              .update({ status: 'LOST' })
              .eq('vehicle_id', it.vehicle_id);
          }
        }

        await client.from('receivable_debts').insert({
          customer_id: ag.customer_id,
          agreement_id: ag.agreement_id,
          debt_type: 'LATE_RETURN',
          amount: overdueFee,
          description: `Overdue >24h unrecovered vehicle incident (${lateDays} late days)`,
          status: 'UNPAID',
        });

        await client
          .from('customers')
          .update({ is_restricted: true })
          .eq('customer_id', ag.customer_id);

        incidentAgreements.push(ag.agreement_id);
      } else {
        flaggedOverdue.push(ag.agreement_id);
      }
    }

    return { flaggedOverdue, incidentAgreements };
  }

  /**
   * [AGREEMENT-01] Booking Creation Permission
   * - CUSTOMER chỉ được đặt cho chính mình, kênh ONLINE (giữ chỗ 15p + cọc 30%),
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
        '*, items:rental_agreement_items(*), customer:customers(*), pickup_branch:branches!pickup_branch_id(*), return_branch:branches!return_branch_id(*)',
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
      throw new NotFoundException(`Rental agreement '${agreementId}' not found`);
    }
    this.assertAgreementOwnership(data, user);
    return data;
  }
}
