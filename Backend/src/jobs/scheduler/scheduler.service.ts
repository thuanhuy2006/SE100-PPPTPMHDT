import {
  Injectable,
  Logger,
  OnModuleInit,
  OnModuleDestroy,
  NotImplementedException,
  InternalServerErrorException,
  Optional,
} from '@nestjs/common';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { RentalAgreementsService } from '../../modules/rental-agreements/rental-agreements.service';
import { TrafficFineService } from '../../modules/debts/traffic-fine.service';
import { VehicleGpsService } from '../../modules/vehicles/vehicle-gps.service';
import { BranchScopedUser, resolveScopedBranchId } from '../../core/auth/branch-scope.helper';
import { SchedulerAlertsSummary } from '@shared/types';
import { publishChange } from '../../core/realtime/realtime-hub';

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
const VN_OFFSET_MS = 7 * 60 * ONE_MINUTE;
const DEFAULT_DAILY_HOUR_VN = 8; // 08:00 sáng giờ Việt Nam (UTC+7)
const DEFAULT_VNPAY_TTL_MS = 15 * ONE_MINUTE;
const VNPAY_EXPIRE_GRACE_MS = 2 * ONE_MINUTE;

/** Trả về ngày hiện tại dạng YYYY-MM-DD theo múi giờ Việt Nam (UTC+7). */
export function getVietnamDateKey(date = new Date()): string {
  return new Date(date.getTime() + VN_OFFSET_MS).toISOString().slice(0, 10);
}

/**
 * Tính số mili-giây còn lại tới khung giờ cố định tiếp theo theo giờ Việt Nam (UTC+7).
 * Mặc định 08:00:00 sáng giờ Việt Nam.
 */
export function msUntilNextVietnamDailyRun(
  now = new Date(),
  targetHourVn = DEFAULT_DAILY_HOUR_VN,
  targetMinuteVn = 0,
): number {
  const vnNow = new Date(now.getTime() + VN_OFFSET_MS);
  let targetUtcMs =
    Date.UTC(
      vnNow.getUTCFullYear(),
      vnNow.getUTCMonth(),
      vnNow.getUTCDate(),
      targetHourVn,
      targetMinuteVn,
      0,
      0,
    ) - VN_OFFSET_MS;

  if (targetUtcMs <= now.getTime()) {
    targetUtcMs += ONE_DAY;
  }

  return targetUtcMs - now.getTime();
}

@Injectable()
export class SchedulerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SchedulerService.name);
  private timers: NodeJS.Timeout[] = [];
  private dailyTimer: NodeJS.Timeout | null = null;
  private startupTimer: NodeJS.Timeout | null = null;
  private lastDailyRunVnDate: string | null = null;
  private destroyed = false;

  constructor(
    private supabaseService: SupabaseService,
    private rentalAgreementsService: RentalAgreementsService,
    private trafficFineService: TrafficFineService,
    @Optional() private vehicleGpsService?: VehicleGpsService,
  ) {}

  /**
   * [BE2-08] + [BE1-07] + [BE2-17] Lịch chạy định kỳ:
   * - Mỗi 1 phút: hủy đơn quá hạn giữ chỗ chưa cọc (lý do DEPOSIT_EXPIRED).
   * - Mỗi 10 phút: quét quá hạn trả xe, mất tín hiệu GPS & đóng giao dịch VNPAY PENDING đã hết hạn link.
   * - Hàng ngày: chạy theo giờ cố định (08:00 sáng giờ Việt Nam UTC+7) + chạy bù ngay khi khởi động.
   */
  onModuleInit() {
    this.destroyed = false;
    this.logger.log('⏰ Starting Background Scheduler (1m / 10m / daily 08:00 VN + startup catch-up)...');

    this.schedule(ONE_MINUTE, () => this.handleAutoCancelExpiredBookings(), 'auto-cancel-bookings');
    this.schedule(TEN_MINUTES, () => this.runTenMinuteJobs(), 'ten-minute-jobs');
    this.scheduleNextDailyRun();

    // BE2-17: Chạy bù ngay khi khởi động để server restart hằng ngày vẫn có đủ cảnh báo
    this.startupTimer = setTimeout(() => {
      this.startupTimer = null;
      if (!this.destroyed) {
        void this.runSafely('daily-jobs-startup-catchup', () => this.runDailyJobsIfNeeded());
      }
    }, 0);
    this.startupTimer.unref?.();
  }

  /** Chạy các job mỗi 10 phút tuần tự, lỗi của job này không chặn job khác. */
  async runTenMinuteJobs(): Promise<void> {
    await this.runSafely('evaluate-overdue', () =>
      this.rentalAgreementsService.evaluateOverdueAndIncidents(),
    );
    // [BE1-18] Hủy đơn khách không đến nhận xe (NO_SHOW)
    await this.runSafely('no-show-bookings', () => this.rentalAgreementsService.handleNoShows());
    if (this.vehicleGpsService) {
      await this.runSafely('gps-signal-lost', () =>
        this.vehicleGpsService!.evaluateSignalLostVehicles(),
      );
    }
    await this.runSafely('expire-pending-vnpay', () => this.expireStalePendingVnPayTransactions());
  }

  onModuleDestroy() {
    this.destroyed = true;
    this.timers.forEach((t) => clearInterval(t));
    this.timers = [];
    if (this.dailyTimer) {
      clearTimeout(this.dailyTimer);
      this.dailyTimer = null;
    }
    if (this.startupTimer) {
      clearTimeout(this.startupTimer);
      this.startupTimer = null;
    }
  }

  /** Chạy các job hằng ngày nếu hôm nay (theo giờ Việt Nam) chưa chạy. */
  async runDailyJobsIfNeeded(now = new Date()): Promise<boolean> {
    const todayVn = getVietnamDateKey(now);
    if (this.lastDailyRunVnDate === todayVn) {
      return false;
    }
    this.lastDailyRunVnDate = todayVn;
    await this.runDailyJobs();
    return true;
  }

  /** Chạy các job hằng ngày tuần tự, lỗi của job này không chặn job khác. */
  async runDailyJobs(): Promise<void> {
    await this.runSafely('insurance-expiry', () => this.checkInsuranceExpiryWarnings());
    await this.runSafely('odometer-maintenance', () => this.checkOdometerMaintenanceWarnings());
    await this.runSafely('overdue-debts', () => this.checkOverdueDebtsAndRestrictCustomers());
    await this.runSafely('traffic-fines', () => this.trafficFineService.scanAndSyncTrafficFines());
  }

  private scheduleNextDailyRun(now = new Date()): void {
    if (this.destroyed) return;
    const delayMs = msUntilNextVietnamDailyRun(now, DEFAULT_DAILY_HOUR_VN, 0);
    this.dailyTimer = setTimeout(async () => {
      this.dailyTimer = null;
      if (this.destroyed) return;
      await this.runSafely('daily-jobs', () => this.runDailyJobsIfNeeded());
      this.scheduleNextDailyRun();
    }, delayMs);
    this.dailyTimer.unref?.();
  }

  private schedule(intervalMs: number, job: () => Promise<unknown>, name: string): void {
    const timer = setInterval(() => void this.runSafely(name, job), intervalMs);
    timer.unref?.();
    this.timers.push(timer);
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
   * Automatically cancels them with distinct reason `DEPOSIT_EXPIRED` (BE2-18)
   * and frees up vehicle slots for other customers.
   * NOTE (BE2-13 #5): Does NOT immediately close PENDING VNPAY transactions so late
   * payments before link expiry are still captured & refunded.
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
        const cancelNote = 'Auto-canceled: 15-minute deposit window expired';
        try {
          // BE2-18: Truyền mã lý do riêng DEPOSIT_EXPIRED thay vì mặc định CUSTOMER_CANCELLED
          await this.rentalAgreementsService.cancelBooking(
            ag.agreement_id,
            cancelNote,
            'DEPOSIT_EXPIRED',
          );
          canceledCount++;
        } catch (err: any) {
          if (err instanceof NotImplementedException) {
            // Fallback direct cancellation if RentalAgreementsService.cancelBooking is not yet implemented
            await this.supabaseService
              .getClient()
              .from('rental_agreements')
              .update({
                status: 'CANCELLED',
                cancel_reason: 'DEPOSIT_EXPIRED',
                note: ag.note ? `${ag.note} | ${cancelNote}` : cancelNote,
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
        this.logger.warn(`[Auto-Cancel] Agreement ${ag.agreement_id} has been automatically cancelled (DEPOSIT_EXPIRED).`);
      }
    } catch (err: any) {
      this.logger.error(`Unexpected error during handleAutoCancelExpiredBookings: ${err.message}`);
    }
    return canceledCount;
  }

  /**
   * [BE2-13 #5] + [BE2-24] Đóng mọi giao dịch VNPAY PENDING sau khi link VNPAY đã hết hạn
   * (kể cả giao dịch bỏ dở của đơn còn hiệu lực hoặc đơn đã hủy), cộng thêm khoảng đệm 2 phút cho IPN đến trễ.
   */
  async expireStalePendingVnPayTransactions(now = new Date()): Promise<number> {
    const client = this.supabaseService.getClient();
    const { data: pendingTxs, error } = await client
      .from('payment_transactions')
      .select(
        'transaction_id, agreement_id, transaction_type, expires_at, created_at, agreement:rental_agreements(status, booking_expires_at)',
      )
      .eq('payment_method', 'VNPAY')
      .eq('status', 'PENDING');

    if (error) {
      this.logger.error(`Error querying pending VNPAY transactions: ${error.message}`);
      throw new InternalServerErrorException(
        `Không thể truy vấn giao dịch VNPAY đang chờ: ${error.message}`,
      );
    }

    if (!Array.isArray(pendingTxs) || pendingTxs.length === 0) {
      return 0;
    }

    const nowMs = now.getTime();
    const nowIso = now.toISOString();
    let closedCount = 0;

    for (const tx of pendingTxs as any[]) {
      // [NV-03] Khoản hoàn qua VNPAY cũng là VNPAY + PENDING nhưng chờ quản lý xử lý, không có link để hết hạn
      if (tx.transaction_type === 'REFUND') continue;
      const expireSource =
        tx.expires_at ||
        (tx.transaction_type === 'DEPOSIT' ? tx.agreement?.booking_expires_at : null);
      const linkExpireMs = expireSource
        ? new Date(expireSource).getTime()
        : new Date(tx.created_at).getTime() + DEFAULT_VNPAY_TTL_MS;

      if (Number.isNaN(linkExpireMs) || nowMs < linkExpireMs + VNPAY_EXPIRE_GRACE_MS) {
        continue; // Chưa quá hạn link VNPAY -> giữ PENDING để đón callback/IPN trễ
      }

      const { error: updateErr } = await client
        .from('payment_transactions')
        .update({
          status: 'CANCELLED',
          reason: 'VNPAY payment link expired',
          updated_at: nowIso,
        })
        .eq('transaction_id', tx.transaction_id)
        .eq('status', 'PENDING');

      if (!updateErr) {
        closedCount++;
        void publishChange(client, [{ table: 'payment_transactions', match: { transaction_id: tx.transaction_id } }]);
      }
    }

    if (closedCount > 0) {
      this.logger.log(`[VNPAY Cleanup] Closed ${closedCount} expired PENDING VNPAY transaction(s).`);
    }
    return closedCount;
  }

  /**
   * TODO [CRON-02] Check Mandatory Civil Liability Insurance Expiry
   * Assigned to: TRẠNG
   *
   * Objective:
   * [BE2-24] Quét toàn bộ xe đang khai thác có `insurance_expiry_date <= hôm nay + 15 ngày`
   * (bao gồm cả xe ĐÃ hết hạn bảo hiểm). Báo lỗi rõ khi truy vấn DB thất bại.
   */
  async checkInsuranceExpiryWarnings(branchId?: string): Promise<any[]> {
    const today = new Date();
    const thresholdDate = new Date(today.getTime() + 15 * ONE_DAY);

    const todayStr = getVietnamDateKey(today);
    const thresholdStr = getVietnamDateKey(thresholdDate);

    let query = this.supabaseService
      .getClient()
      .from('vehicles')
      .select('vehicle_id, license_plate, insurance_expiry_date, current_branch_id, status')
      .neq('status', 'DECOMMISSIONED')
      .not('insurance_expiry_date', 'is', null)
      .lte('insurance_expiry_date', thresholdStr);

    if (branchId) {
      query = query.eq('current_branch_id', branchId);
    }

    const { data: vehicles, error } = await query;

    if (error) {
      this.logger.error(`Error querying expiring vehicle insurances: ${error.message}`);
      throw new InternalServerErrorException(
        `Không thể truy vấn cảnh báo bảo hiểm xe: ${error.message}`,
      );
    }

    if (vehicles && vehicles.length > 0) {
      for (const v of vehicles) {
        const isExpired = String(v.insurance_expiry_date).slice(0, 10) < todayStr;
        this.logger.warn(
          `[Insurance Warning] Vehicle ${v.license_plate} (ID: ${v.vehicle_id}) insurance ${
            isExpired ? 'EXPIRED' : 'expires'
          } on ${v.insurance_expiry_date}`,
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
   * [BE2-08] + [BE2-24] Chuẩn hóa: cảnh báo khi odometer >= last_maintenance_odo + maintenance_interval_km
   * (mặc định 2.000 km) và ném lỗi rõ khi truy vấn DB thất bại.
   */
  async checkOdometerMaintenanceWarnings(defaultIntervalKm = 2000, branchId?: string): Promise<any[]> {
    let query = this.supabaseService
      .getClient()
      .from('vehicles')
      .select(
        'vehicle_id, license_plate, odometer, last_maintenance_odo, maintenance_interval_km, current_branch_id, status',
      )
      .neq('status', 'DECOMMISSIONED')
      .neq('status', 'MAINTENANCE');

    if (branchId) {
      query = query.eq('current_branch_id', branchId);
    }

    const { data: vehicles, error } = await query;

    if (error) {
      this.logger.error(`Error querying vehicle odometer: ${error.message}`);
      throw new InternalServerErrorException(
        `Không thể truy vấn cảnh báo bảo dưỡng ODO: ${error.message}`,
      );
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
   * [BE2-08] + [BE2-13] + [BE2-18] + [BE2-24] Alerts Summary for Admin & Station Manager Dashboard
   * ADMIN xem toàn hệ thống (hoặc lọc theo branchId); MANAGER chỉ thấy cảnh báo thuộc chi nhánh mình.
   * Lỗi truy vấn ở bất kỳ bảng nào sẽ báo lỗi rõ thay vì lặng lẽ trả danh sách rỗng.
   */
  async getAlertsSummary(
    callerUser?: BranchScopedUser,
    requestedBranchId?: string,
  ): Promise<SchedulerAlertsSummary> {
    const effectiveBranchId = resolveScopedBranchId(callerUser, requestedBranchId);
    const client = this.supabaseService.getClient();
    const now = new Date();
    const todayStr = getVietnamDateKey(now);

    let pendingRefundQuery = client
      .from('payment_transactions')
      .select('transaction_id, agreement_id, branch_id, amount, status, related_transaction_id, reason, created_at')
      .eq('transaction_type', 'REFUND')
      .eq('status', 'PENDING');

    if (effectiveBranchId) {
      pendingRefundQuery = pendingRefundQuery.eq('branch_id', effectiveBranchId);
    }

    const [insuranceExpiring, maintenanceDue, agreementsRes, debtsRes, refundsRes] = await Promise.all([
      this.checkInsuranceExpiryWarnings(effectiveBranchId),
      this.checkOdometerMaintenanceWarnings(2000, effectiveBranchId),
      client
        .from('rental_agreements')
        .select(
          'agreement_id, customer_id, status, expected_return_at, late_grace_hours, pickup_branch_id, return_branch_id',
        )
        .in('status', ['CHECKED_OUT', 'INCIDENT_PROCESSING'])
        .lt('expected_return_at', now.toISOString()),
      client
        .from('receivable_debts')
        .select(
          'debt_id, customer_id, agreement_id, branch_id, debt_type, amount, due_date, agreement:rental_agreements(pickup_branch_id, return_branch_id)',
        )
        .eq('status', 'UNPAID')
        .lt('due_date', todayStr),
      pendingRefundQuery,
    ]);

    if (agreementsRes?.error) {
      throw new InternalServerErrorException(
        `Không thể truy vấn cảnh báo hợp đồng quá hạn: ${agreementsRes.error.message}`,
      );
    }
    if (debtsRes?.error) {
      throw new InternalServerErrorException(
        `Không thể truy vấn cảnh báo công nợ quá hạn: ${debtsRes.error.message}`,
      );
    }
    if (refundsRes?.error) {
      throw new InternalServerErrorException(
        `Không thể truy vấn cảnh báo khoản chờ hoàn tiền: ${refundsRes.error.message}`,
      );
    }

    const overdueAgreements = (agreementsRes.data || []).filter((ag: any) => {
      // [NV-01] Trễ trong thời gian ân hạn của hợp đồng thì chưa tính phí nên chưa cảnh báo
      const graceMs = ag.late_grace_hours * 60 * ONE_MINUTE;
      if (now.getTime() - new Date(ag.expected_return_at).getTime() <= graceMs) return false;
      return effectiveBranchId
        ? ag.return_branch_id === effectiveBranchId || ag.pickup_branch_id === effectiveBranchId
        : true;
    });

    const overdueDebts = (debtsRes.data || []).filter((d: any) =>
      effectiveBranchId
        ? d.branch_id === effectiveBranchId ||
          d.agreement?.pickup_branch_id === effectiveBranchId ||
          d.agreement?.return_branch_id === effectiveBranchId
        : true,
    );

    return {
      insuranceExpiring,
      maintenanceDue,
      overdueAgreements,
      overdueDebts,
      pendingRefunds: refundsRes?.data || [],
    };
  }

  /**
   * [BE2-08] Overdue Debts -> Restrict Customers
   * Quét receivable_debts UNPAID có due_date < hôm nay (bao gồm phạt nguội TRAFFIC_FINE)
   * và bật customers.is_restricted = true cho các khách liên quan.
   */
  async checkOverdueDebtsAndRestrictCustomers(): Promise<string[]> {
    const todayStr = getVietnamDateKey(new Date());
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

    void publishChange(client, [{ table: 'customers', match: { customer_id: { in: customerIds } } }]);
    this.logger.warn(`[Overdue Debt] Restricted ${customerIds.length} customer(s) with overdue debts.`);
    return customerIds;
  }
}
