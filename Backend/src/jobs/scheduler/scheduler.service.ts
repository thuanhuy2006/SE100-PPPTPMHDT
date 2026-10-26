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
    this.intervalTimer = setInterval(() => {
      this.handleAutoCancelExpiredBookings();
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
  async handleAutoCancelExpiredBookings(): Promise<void> {
    // TODO: Implement background query and cancellation loop
    this.logger.debug('Running handleAutoCancelExpiredBookings task...');
  }

  /**
   * TODO [CRON-02] Check Mandatory Civil Liability Insurance Expiry
   * Assigned to: TRẠNG
   *
   * Objective:
   * Scan `vehicles` table for vehicles where `insurance_expiry_date` is within next 15 days.
   * Send notification or flag vehicle for station manager.
   */
  async checkInsuranceExpiryWarnings(): Promise<void> {
    throw new NotImplementedException('TODO [CRON-02]: Implement checkInsuranceExpiryWarnings');
  }

  /**
   * TODO [CRON-03] Check Odometer Maintenance Thresholds
   * Assigned to: TRẠNG
   *
   * Objective:
   * Scan `vehicles` table for vehicles exceeding routine oil change / servicing intervals (e.g. every 3,000 km).
   */
  async checkOdometerMaintenanceWarnings(): Promise<void> {
    throw new NotImplementedException('TODO [CRON-03]: Implement checkOdometerMaintenanceWarnings');
  }
}
