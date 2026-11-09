import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { CheckoutAgreementDto } from './dto/checkout.dto';
import { CheckinAgreementDto } from './dto/checkin.dto';
import { VehiclesService } from '../vehicles/vehicles.service';
import { DebtsService } from '../debts/debts.service';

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
  async checkoutAgreement(dto: CheckoutAgreementDto, staffId: string): Promise<any> {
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
  async checkinAgreement(dto: CheckinAgreementDto, staffId: string): Promise<any> {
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

    if (!['CHECKED_OUT', 'INCIDENT_PROCESSING'].includes(agreement.status)) {
      throw new BadRequestException('Rental agreement must be in CHECKED_OUT or INCIDENT_PROCESSING status to check in');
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

    // 3. Process check-in for each item
    for (const item of dto.items) {
      const dbItem = (agreement.rental_agreement_items || []).find(
        (i: any) => i.item_id === item.item_id,
      );

      if (!dbItem) {
        throw new NotFoundException(`Item with ID ${item.item_id} not found in this agreement`);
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

      // Update rental_agreement_items
      const { error: updateItemError } = await this.supabaseService
        .getClient()
        .from('rental_agreement_items')
        .update({
          checkin_odometer: item.checkin_odometer,
          checkin_condition: item.checkin_condition || null,
          checkin_photos: item.checkin_photos || [],
          checkin_staff_id: actualStaffId,
          actual_return_at: nowIso,
          penalty_amount: totalItemPenalty,
          status: 'CHECKED_IN',
          updated_at: nowIso,
        })
        .eq('item_id', item.item_id);

      if (updateItemError) {
        throw new BadRequestException(`Failed to update item ${item.item_id}: ${updateItemError.message}`);
      }

      // Update vehicle location to return branch; route damaged vehicle to MAINTENANCE, healthy to CLEANING
      if (dbItem.vehicle_id) {
        const targetVehicleStatus = damageFee > 0 ? 'MAINTENANCE' : 'CLEANING';
        await this.supabaseService
          .getClient()
          .from('vehicles')
          .update({
            current_branch_id: agreement.return_branch_id,
            status: targetVehicleStatus,
            odometer: item.checkin_odometer,
            updated_at: nowIso,
          })
          .eq('vehicle_id', dbItem.vehicle_id);
      }

      // Create penalty debts if damage or overtime occurred (Standard English descriptions)
      if (damageFee > 0) {
        await this.debtsService.create({
          customer_id: agreement.customer_id,
          agreement_id: agreement.agreement_id,
          item_id: dbItem.item_id,
          debt_type: 'DAMAGE_COMPENSATION',
          amount: damageFee,
          description: item.penalty_reason || 'Compensation for vehicle damage or missing accessories upon return',
        });
      }

      if (itemLateFee > 0) {
        await this.debtsService.create({
          customer_id: agreement.customer_id,
          agreement_id: agreement.agreement_id,
          item_id: dbItem.item_id,
          debt_type: 'LATE_RETURN',
          amount: itemLateFee,
          description: `Late return surcharge (${lateHours.toFixed(1)} hours overdue)`,
        });
      }
    }

    // 4. Check if all items in this agreement are now CHECKED_IN
    const { data: remainingItems } = await this.supabaseService
      .getClient()
      .from('rental_agreement_items')
      .select('item_id')
      .eq('agreement_id', dto.agreement_id)
      .neq('status', 'CHECKED_IN');

    let isCompleted = false;
    if (!remainingItems || remainingItems.length === 0) {
      isCompleted = true;
      await this.supabaseService
        .getClient()
        .from('rental_agreements')
        .update({
          status: 'COMPLETED',
          updated_at: nowIso,
        })
        .eq('agreement_id', dto.agreement_id);
    }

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

  /**
   * [OPERATIONS-03] Calculate Check-in Surcharge (UTC-09 to UTC-12 Decision Table Rules 1-4)
   */
  calculateCheckinSurcharge(params: {
    hoursLate?: number;
    missingFuelLiters?: number;
    missingHelmets?: number;
    missingRaincoats?: number;
    hasNewDamage?: boolean;
    garageRepairQuoteAmount?: number | null;
    discountPercent?: number;
    managerId?: string;
    reason?: string;
  }): { totalSurcharge: number; subtotal: number; discountAmount: number } {
    if (
      params.hasNewDamage &&
      (params.garageRepairQuoteAmount === null || params.garageRepairQuoteAmount === undefined)
    ) {
      throw new BadRequestException('New damage requires an approved Garage Repair Quote');
    }

    const lateFee = (params.hoursLate || 0) * 30000;
    const fuelFee = (params.missingFuelLiters || 0) * 30000;
    const accessoryFee =
      (params.missingHelmets || 0) * 150000 + (params.missingRaincoats || 0) * 50000;
    const damageFee = params.hasNewDamage ? params.garageRepairQuoteAmount || 0 : 0;

    const subtotal = lateFee + fuelFee + accessoryFee + damageFee;

    let discountAmount = 0;
    if (params.discountPercent && params.discountPercent > 0) {
      if (!params.managerId || !params.reason) {
        throw new BadRequestException('Manager approval and reason are mandatory for discounts');
      }
      discountAmount = Math.round((subtotal * params.discountPercent) / 100);
    }

    const totalSurcharge = Math.max(0, subtotal - discountAmount);
    return { totalSurcharge, subtotal, discountAmount };
  }

  /**
   * Helper to resolve staff UUID from either staff_id or auth user_id
   */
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
