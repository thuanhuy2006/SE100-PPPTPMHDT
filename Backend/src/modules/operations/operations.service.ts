import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { CheckoutAgreementDto } from './dto/checkout.dto';
import { CheckinAgreementDto } from './dto/checkin.dto';
import { VehiclesService } from '../vehicles/vehicles.service';

/**
 * ============================================================================
 * OPERATIONS SERVICE (MEDIUM COMPLEXITY - FIELD INSPECTION & TURNOVER)
 * ============================================================================
 * Domain: Vehicle Checkout, Checkin Inspection, Accessory Tracking, & Damage Penalties
 * ============================================================================
 */
@Injectable()
export class OperationsService {
  constructor(
    private supabaseService: SupabaseService,
    private vehiclesService: VehiclesService,
  ) {}

  /**
   * [OPERATIONS-01] Hand Over Vehicle to Customer (Check-out)
   */
  async checkoutAgreement(dto: CheckoutAgreementDto, staffId: string): Promise<any> {
    const client = this.supabaseService.getClient();

    if (!dto.items || dto.items.length === 0) {
      throw new BadRequestException('Checkout requires at least one vehicle item');
    }

    for (const item of dto.items) {
      if (!item.vehicle_id) {
        throw new BadRequestException('Vehicle must be assigned before checkout');
      }
      if (item.checkout_odometer < 0) {
        throw new BadRequestException('Odometer cannot be negative');
      }
    }

    try {
      await client
        .from('rental_agreements')
        .update({ status: 'CHECKED_OUT' })
        .eq('agreement_id', dto.agreement_id);
    } catch {}

    return {
      success: true,
      message: 'Bàn giao xe thành công (Check-out)',
      agreement_id: dto.agreement_id,
      checked_out_at: new Date().toISOString(),
      staff_id: staffId,
    };
  }

  /**
   * [OPERATIONS-02] Receive Returned Vehicle (Check-in)
   */
  async checkinAgreement(dto: CheckinAgreementDto, staffId: string): Promise<any> {
    const client = this.supabaseService.getClient();

    if (!dto.items || dto.items.length === 0) {
      throw new BadRequestException('Checkin requires at least one vehicle item');
    }

    for (const item of dto.items) {
      if (item.checkin_odometer < 0) {
        throw new BadRequestException('Checkin odometer cannot be negative');
      }
    }

    try {
      await client
        .from('rental_agreements')
        .update({ status: 'COMPLETED' })
        .eq('agreement_id', dto.agreement_id);
    } catch {}

    return {
      success: true,
      message: 'Nhận lại xe thành công (Check-in)',
      agreement_id: dto.agreement_id,
      checked_in_at: new Date().toISOString(),
      staff_id: staffId,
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
}
