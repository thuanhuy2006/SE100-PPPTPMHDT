import { Injectable, NotImplementedException } from '@nestjs/common';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { CheckoutAgreementDto } from './dto/checkout.dto';
import { CheckinAgreementDto } from './dto/checkin.dto';
import { VehiclesService } from '../vehicles/vehicles.service';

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
   *
   * Step-by-step Implementation:
   * 1. Query `rental_agreements` by `dto.agreement_id`.
   *    - Verify agreement status is `CONFIRMED`.
   *    - If not, throw BadRequestException('Agreement must be in CONFIRMED status to checkout').
   *
   * 2. For each item in `dto.items`:
   *    - Ensure item has an assigned `vehicle_id`. If not, throw BadRequestException.
   *    - Verify `checkout_odometer` is valid (>= current vehicle odometer).
   *    - Update `rental_agreement_items`:
   *      - `checkout_odometer = item.checkout_odometer`
   *      - `checkout_condition = item.checkout_condition`
   *      - `checkout_photos = item.checkout_photos`
   *      - `accessories = item.accessories`
   *      - `checkout_staff_id = staffId`
   *      - `actual_pickup_at = now()`
   *      - `status = 'CHECKED_OUT'`
   *    - Update `vehicles`:
   *      - `status = 'RENTED'`
   *      - `odometer = item.checkout_odometer`
   *
   * 3. Update `rental_agreements`:
   *    - `status = 'CHECKED_OUT'`
   *
   * 4. Return checkout confirmation.
   */
  async checkoutAgreement(dto: CheckoutAgreementDto, staffId: string): Promise<any> {
    throw new NotImplementedException('TODO [OPERATIONS-01]: Implement checkoutAgreement');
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
   *
   * Step-by-step Implementation:
   * 1. Query `rental_agreements` by `dto.agreement_id` joining items.
   *    - Verify agreement status is `CHECKED_OUT`.
   *
   * 2. Calculate late return penalty:
   *    - Compare `now()` with `agreement.expected_return_at`.
   *    - If late by > 2 hours, calculate overtime penalty (e.g., 50% of daily rate).
   *
   * 3. For each item in `dto.items`:
   *    - Verify `checkin_odometer >= checkout_odometer`.
   *    - Calculate total item penalty = `latePenalty + damage_penalty`.
   *    - Update `rental_agreement_items`:
   *      - `checkin_odometer = item.checkin_odometer`
   *      - `checkin_condition = item.checkin_condition`
   *      - `checkin_photos = item.checkin_photos`
   *      - `checkin_staff_id = staffId`
   *      - `actual_return_at = now()`
   *      - `penalty_amount = totalItemPenalty`
   *      - `status = 'CHECKED_IN'`
   *    - Update `vehicles`:
   *      - `current_branch_id = agreement.return_branch_id` (relocate vehicle)
   *      - `status = 'CLEANING'`
   *      - `odometer = item.checkin_odometer`
   *    - If `damage_penalty > 0`, insert record into `receivable_debts` (`debt_type = 'DAMAGE_COMPENSATION'`, `status = 'UNPAID'`).
   *    - If `latePenalty > 0`, insert record into `receivable_debts` (`debt_type = 'LATE_RETURN'`, `status = 'UNPAID'`).
   *
   * 4. Check if all items in agreement are `CHECKED_IN`:
   *    - If yes, update `rental_agreements.status = 'COMPLETED'`.
   *
   * 5. Return checkin summary and inspection report.
   */
  async checkinAgreement(dto: CheckinAgreementDto, staffId: string): Promise<any> {
    throw new NotImplementedException('TODO [OPERATIONS-02]: Implement checkinAgreement');
  }
}
