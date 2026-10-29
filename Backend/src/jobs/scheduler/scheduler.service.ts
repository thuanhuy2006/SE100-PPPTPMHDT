import { Injectable, Logger, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { RentalAgreementsService } from '../../modules/rental-agreements/rental-agreements.service';

/**
 * ============================================================================
 * SCHEDULER SERVICE (BACKGROUND CRON AUTOMATION)
 * ============================================================================
 * Domain: Automated 15-Min Expiration Canceling & Fleet Maintenance Scanners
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
   * [CRON-01] Auto-cancel Unpaid Bookings Exceeding 15-Minute Window (TC-15)
   */
  async handleAutoCancelExpiredBookings(): Promise<number> {
    try {
      const client = this.supabaseService.getClient();
      const nowIso = new Date().toISOString();
      const { data: expiredAgreements } = await client
        .from('rental_agreements')
        .select('agreement_id')
        .eq('status', 'PENDING_DEPOSIT')
        .lte('booking_expires_at', nowIso);

      if (expiredAgreements && expiredAgreements.length > 0) {
        for (const ag of expiredAgreements) {
          await this.rentalAgreementsService.cancelBooking(
            ag.agreement_id,
            'Auto-cancel: 15-minute deposit window expired',
          );
        }
        return expiredAgreements.length;
      }
    } catch {}
    return 0;
  }
}
