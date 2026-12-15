import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  ConflictException,
} from '@nestjs/common';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { CheckoutAgreementDto } from './dto/checkout.dto';
import { CheckinAgreementDto } from './dto/checkin.dto';
import { CalculateSurchargeDto } from './dto/calculate-surcharge.dto';
import { VehiclesService } from '../vehicles/vehicles.service';
import { DebtsService } from '../debts/debts.service';
import { SurchargePoliciesService } from '../surcharge-policies/surcharge-policies.service';
import { SurchargeCalculationResult } from '@shared/types';
import { assertBranchAccess, BranchScopedUser } from '../../core/auth/branch-scope.helper';
import { applyWritePlan, WritePlanOp } from '../../core/supabase/write-plan';

/**
 * ============================================================================
 * OPERATIONS SERVICE (MEDIUM COMPLEXITY - FIELD INSPECTION & TURNOVER)
 * ============================================================================
 * Assigned to: TRẠNG
 * Domain: Vehicle Checkout, Checkin Inspection, Accessory Tracking, & Damage Penalties
 * ============================================================================
 */
@Injectable()
export class OperationsService {
  constructor(
    private supabaseService: SupabaseService,
    private vehiclesService: VehiclesService,
    private debtsService: DebtsService,
    private surchargePoliciesService: SurchargePoliciesService,
  ) {}

  /**
   * TODO [OPERATIONS-01] Hand Over Vehicle to Customer (Check-out)
   * Assigned to: TRẠNG
   *
   * Objective:
   * Station staff performs checkout procedure: records initial odometer, inspects
   * exterior condition, attaches 4-angle photos, hands over accessories, and transitions vehicle to RENTED.
   *
   * Input: `dto: CheckoutAgreementDto`, `staffId: string`
   */
  async checkoutAgreement(
    dto: CheckoutAgreementDto,
    staffId: string,
    callerUser?: BranchScopedUser,
  ): Promise<any> {
    // 1. Query agreement and verify status
    const { data: agreement, error: agError } = await this.supabaseService
      .getClient()
      .from('rental_agreements')
      .select('*, rental_agreement_items(*)')
      .eq('agreement_id', dto.agreement_id)
      .single();

    if (agError || !agreement) {
      throw new NotFoundException(`Rental agreement with ID ${dto.agreement_id} not found`);
    }

    // Branch isolation: STAFF/MANAGER can only check out agreements assigned to their pickup branch
    assertBranchAccess(
      callerUser,
      [agreement.pickup_branch_id],
      'Bạn không có quyền bàn giao (Check-out) hợp đồng của chi nhánh khác',
    );

    if (agreement.status !== 'CONFIRMED') {
      throw new BadRequestException('Agreement must be in CONFIRMED status to checkout');
    }

    // Resolve actual staff_id for database foreign key relation
    const actualStaffId = await this.resolveStaffId(staffId);
    const now = new Date().toISOString();

    // 2. Process checkout for each vehicle item
    for (const item of dto.items) {
      const dbItem = (agreement.rental_agreement_items || []).find(
        (i: any) => i.item_id === item.item_id,
      );

      if (!dbItem) {
        throw new NotFoundException(`Item with ID ${item.item_id} not found in this agreement`);
      }

      const vehicleId = item.vehicle_id !== undefined ? item.vehicle_id : dbItem.vehicle_id;
      if (!vehicleId) {
        throw new BadRequestException(`No physical vehicle assigned for item ${item.item_id}`);
      }

      // Verify current vehicle odometer and availability
      const { data: vehicle, error: vError } = await this.supabaseService
        .getClient()
        .from('vehicles')
        .select('vehicle_id, odometer, status')
        .eq('vehicle_id', vehicleId)
        .single();

      if (vError || !vehicle) {
        throw new NotFoundException(`Vehicle with ID ${vehicleId} not found`);
      }

      if (!['AVAILABLE', 'RESERVED'].includes(vehicle.status)) {
        throw new BadRequestException(
          `Vehicle with ID ${vehicleId} is currently in '${vehicle.status}' status and cannot be checked out`,
        );
      }

      if (item.checkout_odometer < vehicle.odometer) {
        throw new BadRequestException(
          `Checkout odometer (${item.checkout_odometer}) cannot be less than vehicle current odometer (${vehicle.odometer})`,
        );
      }

      // Update rental_agreement_items
      const { error: updateItemError } = await this.supabaseService
        .getClient()
        .from('rental_agreement_items')
        .update({
          vehicle_id: vehicleId,
          checkout_odometer: item.checkout_odometer,
          checkout_condition: item.checkout_condition || null,
          checkout_photos: item.checkout_photos || [],
          accessories: item.accessories || dbItem.accessories,
          checkout_staff_id: actualStaffId,
          actual_pickup_at: now,
          status: 'CHECKED_OUT',
          updated_at: now,
        })
        .eq('item_id', item.item_id);

      if (updateItemError) {
        throw new BadRequestException(`Failed to update item ${item.item_id}: ${updateItemError.message}`);
      }

      // Update vehicles status and odometer
      const { error: updateVehicleError } = await this.supabaseService
        .getClient()
        .from('vehicles')
        .update({
          status: 'RENTED',
          odometer: item.checkout_odometer,
          updated_at: now,
        })
        .eq('vehicle_id', vehicleId);

      if (updateVehicleError) {
        throw new BadRequestException(`Failed to update vehicle ${vehicleId}: ${updateVehicleError.message}`);
      }
    }

    // 3. Update rental agreement status to CHECKED_OUT
    const { data: updatedAgreement, error: updateAgError } = await this.supabaseService
      .getClient()
      .from('rental_agreements')
      .update({
        status: 'CHECKED_OUT',
        updated_at: now,
      })
      .eq('agreement_id', dto.agreement_id)
      .select()
      .single();

    if (updateAgError) {
      throw new BadRequestException(`Failed to update agreement status: ${updateAgError.message}`);
    }

    return {
      success: true,
      message: 'Vehicle checkout completed successfully',
      agreement_id: dto.agreement_id,
      agreement: updatedAgreement,
    };
  }

  /**
   * TODO [OPERATIONS-02] Receive Returned Vehicle (Check-in)
   * Assigned to: TRẠNG
   *
   * Objective:
   * Station staff inspects returned vehicle, calculates mileage, checks for late return,
   * assesses damages or missing accessories, creates penalty debts if necessary,
   * and transitions vehicle to CLEANING at the return branch.
   *
   * Input: `dto: CheckinAgreementDto`, `staffId: string`
   */
  async checkinAgreement(
    dto: CheckinAgreementDto,
    staffId: string,
    callerUser?: BranchScopedUser,
  ): Promise<any> {
    // 1. Query agreement and verify status
    const { data: agreement, error: agError } = await this.supabaseService
      .getClient()
      .from('rental_agreements')
      .select('*, rental_agreement_items(*)')
      .eq('agreement_id', dto.agreement_id)
      .single();

    if (agError || !agreement) {
      throw new NotFoundException(`Rental agreement with ID ${dto.agreement_id} not found`);
    }

    // Branch isolation: STAFF/MANAGER chỉ nhận xe trả cho hợp đồng có trạm trả hoặc trạm nhận là chi nhánh mình
    assertBranchAccess(
      callerUser,
      [agreement.return_branch_id, agreement.pickup_branch_id],
      'Bạn không có quyền nhận lại xe (Check-in) cho hợp đồng của chi nhánh khác',
    );

    if (!['CHECKED_OUT', 'INCIDENT_PROCESSING'].includes(agreement.status)) {
      throw new BadRequestException('Rental agreement must be in CHECKED_OUT or INCIDENT_PROCESSING status to check in');
    }

    const requestItems = dto.items || [];
    if (requestItems.length === 0) {
      throw new BadRequestException('At least one item is required to check in');
    }
    const requestedIds = requestItems.map((it) => it.item_id);
    if (new Set(requestedIds).size !== requestedIds.length) {
      throw new BadRequestException('Each item can only appear once in a check-in request');
    }

    const actualStaffId = await this.resolveStaffId(staffId);
    const now = new Date();
    const nowIso = now.toISOString();

    // 2. Calculate late return penalty
    const expectedReturn = new Date(agreement.expected_return_at);
    let lateHours = 0;
    if (now > expectedReturn) {
      const diffMs = now.getTime() - expectedReturn.getTime();
      lateHours = diffMs / (1000 * 60 * 60);
    }

    const dbItems: any[] = agreement.rental_agreement_items || [];
    const itemOps: WritePlanOp[] = [];
    const vehicleOps: WritePlanOp[] = [];
    const debtOps: WritePlanOp[] = [];

    // 3. Build the check-in plan for each item (nothing is written until the whole plan is valid)
    for (const item of requestItems) {
      const dbItem = dbItems.find((i: any) => i.item_id === item.item_id);

      if (!dbItem) {
        throw new NotFoundException(`Item with ID ${item.item_id} not found in this agreement`);
      }

      // Chỉ nhận lại xe đang ở ngoài: chặn nhận trả hai lần (sinh công nợ trùng)
      if (dbItem.status && dbItem.status !== 'CHECKED_OUT') {
        throw new ConflictException(
          `Item ${item.item_id} is in '${dbItem.status}' status and cannot be checked in again`,
        );
      }

      const checkoutOdo = dbItem.checkout_odometer || 0;
      if (item.checkin_odometer < checkoutOdo) {
        throw new BadRequestException(
          `Checkin odometer (${item.checkin_odometer}) cannot be less than checkout odometer (${checkoutOdo})`,
        );
      }

      // Compute late fee per item if delayed by > 2 hours
      let itemLateFee = 0;
      if (lateHours > 2) {
        const dailyPrice = Number(dbItem.daily_price) || 0;
        if (lateHours <= 6) {
          itemLateFee = Math.round(dailyPrice * 0.5);
        } else {
          const extraDays = Math.ceil(lateHours / 24);
          itemLateFee = Math.round(dailyPrice * extraDays);
        }
      }

      const damageFee = Number(item.damage_penalty) || 0;
      const totalItemPenalty = itemLateFee + damageFee;
      // [FE-ADMIN-03] Phụ thu phụ kiện / vệ sinh không phải hư hại: xe không cần vào bảo dưỡng
      const hasNewDamage = dto.has_new_damage ?? damageFee > 0;

      // Guard: chỉ cập nhật khi item vẫn còn CHECKED_OUT (hai yêu cầu đồng thời -> một cái bị 409)
      itemOps.push({
        op: 'update',
        table: 'rental_agreement_items',
        label: `check in item ${item.item_id}`,
        match: { item_id: item.item_id, status: 'CHECKED_OUT' },
        min_rows: 1,
        values: {
          checkin_odometer: item.checkin_odometer,
          checkin_condition: item.checkin_condition || null,
          checkin_photos: item.checkin_photos || [],
          checkin_staff_id: actualStaffId,
          actual_return_at: nowIso,
          penalty_amount: totalItemPenalty,
          status: 'CHECKED_IN',
          updated_at: nowIso,
        },
      });

      // Update vehicle location to return branch; route damaged vehicle to MAINTENANCE, healthy to CLEANING
      if (dbItem.vehicle_id) {
        vehicleOps.push({
          op: 'update',
          table: 'vehicles',
          match: { vehicle_id: dbItem.vehicle_id },
          values: {
            current_branch_id: agreement.return_branch_id,
            status: hasNewDamage ? 'MAINTENANCE' : 'CLEANING',
            odometer: item.checkin_odometer,
            updated_at: nowIso,
          },
        });
      }

      // Create penalty debts if damage or overtime occurred (Standard English descriptions)
      if (damageFee > 0) {
        debtOps.push(
          this.debtInsertOp({
            customer_id: agreement.customer_id,
            agreement_id: agreement.agreement_id,
            item_id: dbItem.item_id,
            debt_type: hasNewDamage ? 'DAMAGE_COMPENSATION' : 'OTHER',
            amount: damageFee,
            description: item.penalty_reason || 'Compensation for vehicle damage or missing accessories upon return',
          }),
        );
      }

      if (itemLateFee > 0) {
        debtOps.push(
          this.debtInsertOp({
            customer_id: agreement.customer_id,
            agreement_id: agreement.agreement_id,
            item_id: dbItem.item_id,
            debt_type: 'LATE_RETURN',
            amount: itemLateFee,
            description: `Late return surcharge (${lateHours.toFixed(1)} hours overdue)`,
          }),
        );
      }
    }

    // 4. Are all (non-cancelled) items checked in after this request?
    const isCompleted = dbItems
      .filter((i: any) => i.status !== 'CANCELLED')
      .every((i: any) => i.status === 'CHECKED_IN' || requestedIds.includes(i.item_id));

    const agreementOps: WritePlanOp[] = isCompleted
      ? [
          {
            op: 'update',
            table: 'rental_agreements',
            label: 'complete agreement',
            match: {
              agreement_id: dto.agreement_id,
              status: { in: ['CHECKED_OUT', 'INCIDENT_PROCESSING'] },
            },
            min_rows: 1,
            values: { status: 'COMPLETED', updated_at: nowIso },
          },
        ]
      : [];

    // Thứ tự: giành item trước, rồi hợp đồng COMPLETED (trigger đặt mọi xe về CLEANING),
    // rồi mới đặt trạng thái từng xe để xe hư vẫn giữ MAINTENANCE. Tất cả trong một transaction.
    await applyWritePlan(this.supabaseService.getClient(), [
      ...itemOps,
      ...agreementOps,
      ...vehicleOps,
      ...debtOps,
    ]);

    return {
      success: true,
      message: isCompleted
        ? 'All vehicles checked in and agreement marked COMPLETED'
        : 'Vehicle checked in successfully',
      agreement_id: dto.agreement_id,
      status: isCompleted ? 'COMPLETED' : 'CHECKED_OUT',
      lateHours: Math.round(lateHours * 10) / 10,
    };
  }

  private debtInsertOp(debt: {
    customer_id: string;
    agreement_id: string;
    item_id: string;
    debt_type: string;
    amount: number;
    description: string;
  }): WritePlanOp {
    return {
      op: 'insert',
      table: 'receivable_debts',
      values: { ...debt, status: 'UNPAID' },
    };
  }

  /**
   * [OPERATIONS-03] Calculate Check-in Surcharge & Penalty Quotation
   *
   * Business Rules:
   * 1. Late return fee (Option B - % of daily rent price):
   *    - <= 2 hours: Free (grace period for bad weather/traffic)
   *    - 2 to 6 hours: 50% of 1 day rent price (dailyPrice * 0.5)
   *    - > 6 hours: Full extra day(s) charged (dailyPrice * ceil(hoursLate / 24))
   * 2. New damage / accident: Mandatory approved Garage Repair Quote from workshop.
   * 3. Missing accessories & dirty vehicle: Configured dynamically via SurchargePolicy table (Admin managed).
   * 4. Motorbikes: NO fuel deduction penalty (customers self-refuel).
   * 5. Strict adherence: NO counter discounts or manager exemptions.
   */
  async calculateCheckinSurcharge(
    dto: CalculateSurchargeDto,
    branchId?: string,
  ): Promise<SurchargeCalculationResult> {
    const dailyPrice = Math.max(0, Number(dto.dailyPrice) || 0);
    const hoursLate = Math.max(0, Number(dto.hoursLate) || 0);

    // 1. Mandatory garage repair quote verification when new damage is reported
    if (dto.hasNewDamage) {
      if (
        dto.garageRepairQuoteAmount === undefined ||
        dto.garageRepairQuoteAmount === null ||
        Number(dto.garageRepairQuoteAmount) <= 0
      ) {
        throw new BadRequestException(
          'New damage requires an approved Garage Repair Quote from repair workshop',
        );
      }
    }

    // 2. Compute late return fee according to Option B
    let lateFee = 0;
    if (hoursLate > 2) {
      if (hoursLate <= 6) {
        lateFee = Math.round(dailyPrice * 0.5);
      } else {
        const extraDays = Math.ceil(hoursLate / 24);
        lateFee = Math.round(dailyPrice * extraDays);
      }
    }

    // 3. Load active surcharge policies for branch (or fallback to defaults)
    let policyMap: Record<string, number> = {};
    try {
      if (this.surchargePoliciesService?.getActivePolicyMap) {
        policyMap = await this.surchargePoliciesService.getActivePolicyMap(branchId);
      }
    } catch {
      policyMap = {};
    }

    const helmetRate = policyMap['HELMET_LOST'] ?? 150000;
    const raincoatRate = policyMap['RAINCOAT_LOST'] ?? 50000;
    const phoneHolderRate = policyMap['PHONE_HOLDER_LOST'] ?? 100000;
    const cleaningRate = policyMap['HEAVY_DIRT_CLEANING'] ?? 70000;

    // 4. Missing accessories surcharge
    const missingHelmets = Math.max(0, Number(dto.missingHelmets) || 0);
    const missingRaincoats = Math.max(0, Number(dto.missingRaincoats) || 0);
    const missingPhoneHolders = Math.max(0, Number(dto.missingPhoneHolders) || 0);

    const helmetFee = missingHelmets * helmetRate;
    const raincoatFee = missingRaincoats * raincoatRate;
    const phoneHolderFee = missingPhoneHolders * phoneHolderRate;
    const accessoryFee = helmetFee + raincoatFee + phoneHolderFee;

    // 5. Deep cleaning fee for heavy mud/dirt
    const cleaningFee = dto.isHeavyDirt ? cleaningRate : 0;

    // 6. Damage compensation fee
    const damageFee = dto.hasNewDamage ? Math.max(0, Number(dto.garageRepairQuoteAmount) || 0) : 0;

    // Total surcharge
    const totalSurcharge = lateFee + damageFee + accessoryFee + cleaningFee;

    return {
      lateFee,
      damageFee,
      accessoryFee,
      cleaningFee,
      totalSurcharge,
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

  /**
   * Helper to resolve staff UUID from either staff_id or auth user_id
   */
  /**
   * [BE2-09] Read Inspection Records (Biên bản giao nhận)
   * Trả về Phiếu giao (checkout_*) và Phiếu nhận (checkin_*) của từng xe trong hợp đồng.
   * CUSTOMER chỉ xem được hợp đồng của chính mình.
   */
  async getInspection(
    agreementId: string,
    user?: { role?: string; profile?: { id?: string } },
  ): Promise<any> {
    const client = this.supabaseService.getClient();

    const { data: agreement, error } = await client
      .from('rental_agreements')
      .select(
        'agreement_id, customer_id, status, pickup_branch_id, return_branch_id, expected_pickup_at, expected_return_at, ' +
          'items:rental_agreement_items(*, vehicle:vehicles(vehicle_id, license_plate, model_id))',
      )
      .eq('agreement_id', agreementId)
      .single();

    if (error || !agreement) {
      throw new NotFoundException(`Agreement with ID ${agreementId} not found`);
    }

    const ag = agreement as any;
    if (user?.role === 'CUSTOMER' && ag.customer_id !== user.profile?.id) {
      throw new ForbiddenException('Bạn chỉ được xem biên bản giao nhận của hợp đồng của mình');
    }
    assertBranchAccess(
      user as BranchScopedUser,
      [ag.pickup_branch_id, ag.return_branch_id],
      'Bạn không có quyền xem biên bản giao nhận của chi nhánh khác',
    );

    const items: any[] = ag.items || [];
    const staffIds = [
      ...new Set(items.flatMap((i) => [i.checkout_staff_id, i.checkin_staff_id]).filter(Boolean)),
    ];
    const staffNames = new Map<string, string>();
    if (staffIds.length > 0) {
      const { data: staffs } = await client
        .from('staffs')
        .select('staff_id, full_name')
        .in('staff_id', staffIds);
      (staffs || []).forEach((s: any) => staffNames.set(s.staff_id, s.full_name));
    }

    return {
      agreement_id: ag.agreement_id,
      customer_id: ag.customer_id,
      status: ag.status,
      pickup_branch_id: ag.pickup_branch_id,
      return_branch_id: ag.return_branch_id,
      expected_pickup_at: ag.expected_pickup_at,
      expected_return_at: ag.expected_return_at,
      items: items.map((i) => ({
        item_id: i.item_id,
        status: i.status,
        vehicle: i.vehicle || null,
        accessories: i.accessories || [],
        checkout: {
          odometer: i.checkout_odometer,
          condition: i.checkout_condition,
          photos: i.checkout_photos || [],
          staff_id: i.checkout_staff_id,
          staff_name: staffNames.get(i.checkout_staff_id) || null,
          at: i.actual_pickup_at,
        },
        checkin: {
          odometer: i.checkin_odometer,
          condition: i.checkin_condition,
          photos: i.checkin_photos || [],
          staff_id: i.checkin_staff_id,
          staff_name: staffNames.get(i.checkin_staff_id) || null,
          at: i.actual_return_at,
          penalty_amount: Number(i.penalty_amount || 0),
        },
      })),
    };
  }

  private async resolveStaffId(identifier: string): Promise<string | null> {
    if (!identifier) return null;

    const { data: staffByStaffId } = await this.supabaseService
      .getClient()
      .from('staffs')
      .select('staff_id')
      .eq('staff_id', identifier)
      .maybeSingle();

    if (staffByStaffId) {
      return staffByStaffId.staff_id;
    }

    const { data: staffByUserId } = await this.supabaseService
      .getClient()
      .from('staffs')
      .select('staff_id')
      .eq('user_id', identifier)
      .maybeSingle();

    if (staffByUserId) {
      return staffByUserId.staff_id;
    }

    return null;
  }
}
