import {
  Injectable,
  Logger,
  OnModuleInit,
  OnModuleDestroy,
  NotImplementedException,
  Optional,
} from '@nestjs/common';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { RentalAgreementsService } from '../../modules/rental-agreements/rental-agreements.service';
import { TrafficFineService } from '../../modules/debts/traffic-fine.service';
import { VehicleGpsService } from '../../modules/vehicles/vehicle-gps.service';

/**
 * ============================================================================
 * SCHEDULER SERVICE (MEDIUM COMPLEXITY - BACKGROUND CRON AUTOMATION)
 * ============================================================================
 * Assigned to: TRẠNG
 * Domain: Automated 15-Min Expiration Canceling & Fleet Maintenance Alert Scanners
 * ============================================================================
 */
const ONE_MINUTE = 60 * 1000;
const TEN_MINUTES = 10 * ONE_MINUTE;
const ONE_DAY = 24 * 60 * ONE_MINUTE;

@Injectable()
export class SchedulerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SchedulerService.name);
  private timers: NodeJS.Timeout[] = [];

  constructor(
    private supabaseService: SupabaseService,
    private rentalAgreementsService: RentalAgreementsService,
    private trafficFineService: TrafficFineService,
    @Optional() private vehicleGpsService?: VehicleGpsService,
  ) {}

  /**
   * [BE2-08] + [BE1-07] Lịch chạy định kỳ:
   * - Mỗi 1 phút: hủy đơn giữ chỗ quá 15 phút.
   * - Mỗi 10 phút: quét quá hạn trả xe (20:00 + 2h / >24h) & quét mất tín hiệu GPS.
   * - Hàng ngày: bảo hiểm 15 ngày, bảo dưỡng ODO, nợ quá hạn, phạt nguội.
   */
  onModuleInit() {
    this.logger.log('⏰ Starting Background Scheduler (1m / 10m / daily)...');

    this.schedule(ONE_MINUTE, () => this.handleAutoCancelExpiredBookings(), 'auto-cancel-bookings');
    this.schedule(TEN_MINUTES, () => this.runTenMinuteJobs(), 'ten-minute-jobs');
    this.schedule(ONE_DAY, () => this.runDailyJobs(), 'daily-jobs');
  }

  /** Chạy các job mỗi 10 phút tuần tự, lỗi của job này không chặn job khác. */
  async runTenMinuteJobs(): Promise<void> {
    await this.runSafely('evaluate-overdue', () =>
      this.rentalAgreementsService.evaluateOverdueAndIncidents(),
    );
    if (this.vehicleGpsService) {
      await this.runSafely('gps-signal-lost', () =>
        this.vehicleGpsService!.evaluateSignalLostVehicles(),
      );
    }
  }

  onModuleDestroy() {
    this.timers.forEach((t) => clearInterval(t));
    this.timers = [];
  }

  /** Chạy các job hằng ngày tuần tự, lỗi của job này không chặn job khác. */
  async runDailyJobs(): Promise<void> {
    await this.runSafely('insurance-expiry', () => this.checkInsuranceExpiryWarnings());
    await this.runSafely('odometer-maintenance', () => this.checkOdometerMaintenanceWarnings());
    await this.runSafely('overdue-debts', () => this.checkOverdueDebtsAndRestrictCustomers());
    await this.runSafely('traffic-fines', () => this.trafficFineService.scanAndSyncTrafficFines());
  }

  private schedule(intervalMs: number, job: () => Promise<unknown>, name: string): void {
    this.timers.push(setInterval(() => void this.runSafely(name, job), intervalMs));
  }

  /** Bọc try/catch để job lỗi không làm crash server. */
  private async runSafely(name: string, job: () => Promise<unknown>): Promise<void> {
    try {
      await job();
    } catch (err: any) {
      this.logger.error(`[Scheduler] Job "${name}" failed: ${err?.message || err}`);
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
   * Scan `vehicles` table for vehicles exceeding routine oil change / servicing intervals.
   * [BE2-08] Chuẩn hóa: cảnh báo khi odometer >= last_maintenance_odo + maintenance_interval_km
   * (mặc định 2.000 km) thay vì chia lấy dư % 3000.
   */
  async checkOdometerMaintenanceWarnings(defaultIntervalKm = 2000): Promise<any[]> {
    const { data: vehicles, error } = await this.supabaseService
      .getClient()
      .from('vehicles')
      .select(
        'vehicle_id, license_plate, odometer, last_maintenance_odo, maintenance_interval_km, current_branch_id, status',
      )
      .neq('status', 'DECOMMISSIONED')
      .neq('status', 'MAINTENANCE');

    if (error) {
      this.logger.error(`Error querying vehicle odometer: ${error.message}`);
      return [];
    }

    const flagged = (vehicles || []).filter((v) => {
      const interval = Number(v.maintenance_interval_km) || defaultIntervalKm;
      const lastOdo = Number(v.last_maintenance_odo) || 0;
      return Number(v.odometer) >= lastOdo + interval;
    });

    for (const v of flagged) {
      this.logger.warn(
        `[Maintenance Warning] Vehicle ${v.license_plate} (ODO: ${v.odometer} km, last service: ${v.last_maintenance_odo || 0} km) is due for maintenance`,
      );
    }

    return flagged;
  }

  /**
   * [BE2-08] Alerts Summary for Admin Dashboard (chỉ đọc, không thay đổi dữ liệu)
   */
  async getAlertsSummary(): Promise<{
    insuranceExpiring: any[];
    maintenanceDue: any[];
    overdueAgreements: any[];
    overdueDebts: any[];
  }> {
    const client = this.supabaseService.getClient();
    const nowIso = new Date().toISOString();
    const todayStr = nowIso.split('T')[0];

    const [insuranceExpiring, maintenanceDue, agreementsRes, debtsRes] = await Promise.all([
      this.checkInsuranceExpiryWarnings(),
      this.checkOdometerMaintenanceWarnings(),
      client
        .from('rental_agreements')
        .select('agreement_id, customer_id, status, expected_return_at, return_branch_id')
        .in('status', ['CHECKED_OUT', 'INCIDENT_PROCESSING'])
        .lt('expected_return_at', nowIso),
      client
        .from('receivable_debts')
        .select('debt_id, customer_id, debt_type, amount, due_date')
        .eq('status', 'UNPAID')
        .lt('due_date', todayStr),
    ]);

    return {
      insuranceExpiring,
      maintenanceDue,
      overdueAgreements: agreementsRes.data || [],
      overdueDebts: debtsRes.data || [],
    };
  }

  /**
   * [BE2-08] Overdue Debts -> Restrict Customers
   * Quét receivable_debts UNPAID có due_date < hôm nay (bao gồm phạt nguội TRAFFIC_FINE)
   * và bật customers.is_restricted = true cho các khách liên quan.
   */
  async checkOverdueDebtsAndRestrictCustomers(): Promise<string[]> {
    const todayStr = new Date().toISOString().split('T')[0];
    const client = this.supabaseService.getClient();

    const { data: overdueDebts, error } = await client
      .from('receivable_debts')
      .select('debt_id, customer_id, due_date')
      .eq('status', 'UNPAID')
      .lt('due_date', todayStr);

    if (error) {
      this.logger.error(`Error querying overdue debts: ${error.message}`);
      return [];
    }

    const customerIds = [...new Set((overdueDebts || []).map((d) => d.customer_id).filter(Boolean))];
    if (customerIds.length === 0) {
      return [];
    }

    const { error: updateError } = await client
      .from('customers')
      .update({ is_restricted: true, updated_at: new Date().toISOString() })
      .in('customer_id', customerIds)
      .eq('is_restricted', false);

    if (updateError) {
      this.logger.error(`Error restricting customers with overdue debts: ${updateError.message}`);
      return [];
    }

    this.logger.warn(`[Overdue Debt] Restricted ${customerIds.length} customer(s) with overdue debts.`);
    return customerIds;
  }
}
