import { Injectable, Logger, OnModuleInit, OnModuleDestroy, NotImplementedException } from '@nestjs/common';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { RentalAgreementsService } from '../../modules/rental-agreements/rental-agreements.service';

/**
 * ============================================================================
 * SCHEDULER SERVICE (MEDIUM COMPLEXITY - BACKGROUND CRON AUTOMATION)
 * ============================================================================
 * Assigned to: TRẠNG
 * Domain: Automated 15-Min Expiration Canceling & Fleet Maintenance Alert Scanners
 * ============================================================================
 */
@Injectable()
export class SchedulerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SchedulerService.name);
  private intervalTimer: NodeJS.Timeout | null = null;

  constructor(
    private supabaseService: SupabaseService,
    private rentalAgreementsService: RentalAgreementsService,
  ) {}

  onModuleInit() {
    this.logger.log('⏰ Starting Background Scheduler (Heartbeat: 60s)...');
    // Runs periodically every 60 seconds
    this.intervalTimer = setInterval(async () => {
      await this.handleAutoCancelExpiredBookings();
    }, 60 * 1000);
  }

  onModuleDestroy() {
    if (this.intervalTimer) {
      clearInterval(this.intervalTimer);
    }
  }

  /**
   * TODO [CRON-01] Auto-cancel Unpaid Bookings Exceeding 15-Minute Window
   * Assigned to: TRẠNG
   *
   * Objective:
   * Periodic background routine that sweeps `rental_agreements` for bookings
   * where `status = 'PENDING_DEPOSIT'` and `booking_expires_at <= now()`.
   * Automatically cancels them and frees up vehicle slots for other customers.
   *
   * Step-by-step Implementation:
   * 1. Query table `rental_agreements` where:
   *    `status = 'PENDING_DEPOSIT'` AND `booking_expires_at <= new Date().toISOString()`.
   * 2. For each expired agreement found:
   *    - Call `this.rentalAgreementsService.cancelBooking(ag.agreement_id, 'Auto-canceled: 15-minute deposit window expired')`.
   *    - Log warning message with `agreement_id`.
   */
  async handleAutoCancelExpiredBookings(): Promise<number> {
    let canceledCount = 0;
    try {
      const now = new Date().toISOString();
      const { data: expiredAgreements, error } = await this.supabaseService
        .getClient()
        .from('rental_agreements')
        .select('agreement_id, booking_expires_at, note')
        .eq('status', 'PENDING_DEPOSIT')
        .lte('booking_expires_at', now);

      if (error) {
        this.logger.error(`Error querying expired agreements: ${error.message}`);
        return 0;
      }

      if (!expiredAgreements || expiredAgreements.length === 0) {
        return 0;
      }

      this.logger.log(`Found ${expiredAgreements.length} expired booking(s) pending deposit.`);

      for (const ag of expiredAgreements) {
        const cancelReason = 'Auto-canceled: 15-minute deposit window expired';
        try {
          await this.rentalAgreementsService.cancelBooking(ag.agreement_id, cancelReason);
          canceledCount++;
        } catch (err: any) {
          if (err instanceof NotImplementedException) {
            // Fallback direct cancellation if RentalAgreementsService.cancelBooking is not yet implemented
            await this.supabaseService
              .getClient()
              .from('rental_agreements')
              .update({
                status: 'CANCELLED',
                note: ag.note ? `${ag.note} | ${cancelReason}` : cancelReason,
                updated_at: new Date().toISOString(),
              })
              .eq('agreement_id', ag.agreement_id);

            // Revert assigned vehicles back to AVAILABLE
            const { data: items } = await this.supabaseService
              .getClient()
              .from('rental_agreement_items')
              .select('vehicle_id')
              .eq('agreement_id', ag.agreement_id);

            const vehicleIds = (items || []).map((i) => i.vehicle_id).filter(Boolean);
            if (vehicleIds.length > 0) {
              await this.supabaseService
                .getClient()
                .from('vehicles')
                .update({ status: 'AVAILABLE', updated_at: new Date().toISOString() })
                .in('vehicle_id', vehicleIds);
            }
            canceledCount++;
          } else {
            this.logger.error(`Failed to cancel agreement ${ag.agreement_id}: ${err.message}`);
            continue;
          }
        }
        this.logger.warn(`[Auto-Cancel] Agreement ${ag.agreement_id} has been automatically cancelled.`);
      }
    } catch (err: any) {
      this.logger.error(`Unexpected error during handleAutoCancelExpiredBookings: ${err.message}`);
    }
    return canceledCount;
  }

  /**
   * TODO [CRON-02] Check Mandatory Civil Liability Insurance Expiry
   * Assigned to: TRẠNG
   *
   * Objective:
   * Scan `vehicles` table for vehicles where `insurance_expiry_date` is within next 15 days.
   * Send notification or flag vehicle for station manager.
   */
  async checkInsuranceExpiryWarnings(): Promise<any[]> {
    const today = new Date();
    const thresholdDate = new Date();
    thresholdDate.setDate(today.getDate() + 15);

    const todayStr = today.toISOString().split('T')[0];
    const thresholdStr = thresholdDate.toISOString().split('T')[0];

    const { data: vehicles, error } = await this.supabaseService
      .getClient()
      .from('vehicles')
      .select('vehicle_id, license_plate, insurance_expiry_date, current_branch_id, status')
      .not('insurance_expiry_date', 'is', null)
      .lte('insurance_expiry_date', thresholdStr)
      .gte('insurance_expiry_date', todayStr);

    if (error) {
      this.logger.error(`Error querying expiring vehicle insurances: ${error.message}`);
      return [];
    }

    if (vehicles && vehicles.length > 0) {
      for (const v of vehicles) {
        this.logger.warn(
          `[Insurance Warning] Vehicle ${v.license_plate} (ID: ${v.vehicle_id}) insurance expires on ${v.insurance_expiry_date}`,
        );
      }
    }

    return vehicles || [];
  }

  /**
   * TODO [CRON-03] Check Odometer Maintenance Thresholds
   * Assigned to: TRẠNG
   *
   * Objective:
   * Scan `vehicles` table for vehicles exceeding routine oil change / servicing intervals (e.g. every 3,000 km).
   */
  async checkOdometerMaintenanceWarnings(intervalKm = 3000): Promise<any[]> {
    const { data: vehicles, error } = await this.supabaseService
      .getClient()
      .from('vehicles')
      .select('vehicle_id, license_plate, odometer, current_branch_id, status')
      .neq('status', 'DECOMMISSIONED')
      .neq('status', 'MAINTENANCE');

    if (error) {
      this.logger.error(`Error querying vehicle odometer: ${error.message}`);
      return [];
    }

    // Identify vehicles whose mileage modulo interval suggests servicing is due
    const flagged = (vehicles || []).filter((v) => {
      const remainder = v.odometer % intervalKm;
      // If within 100km past or before the service milestone
      return remainder >= intervalKm - 100 || remainder <= 100;
    });

    for (const v of flagged) {
      this.logger.warn(
        `[Maintenance Warning] Vehicle ${v.license_plate} (ODO: ${v.odometer} km) is near or past maintenance milestone (${intervalKm} km)`,
      );
    }

    return flagged;
  }
}
