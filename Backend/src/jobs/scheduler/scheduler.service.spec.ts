import { Test, TestingModule } from '@nestjs/testing';
import { ForbiddenException } from '@nestjs/common';
import {
  SchedulerService,
  getVietnamDateKey,
  msUntilNextVietnamDailyRun,
} from './scheduler.service';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { RentalAgreementsService } from '../../modules/rental-agreements/rental-agreements.service';
import { TrafficFineService } from '../../modules/debts/traffic-fine.service';
import { VehicleGpsService } from '../../modules/vehicles/vehicle-gps.service';

describe('SchedulerService (Cron Job 15m Expiration, Daily VN Schedule & Scoped Alerts)', () => {
  let service: SchedulerService;
  let mockSupabaseService: any;
  let mockRentalService: any;
  let mockTrafficFineService: any;
  let mockVehicleGpsService: any;

  beforeEach(async () => {
    mockRentalService = {
      cancelBooking: jest.fn().mockResolvedValue({ success: true }),
      evaluateOverdueAndIncidents: jest.fn().mockResolvedValue({ flaggedOverdue: [], incidentAgreements: [] }),
    };
    mockTrafficFineService = {
      scanAndSyncTrafficFines: jest
        .fn()
        .mockResolvedValue({ scannedVehicles: 0, violationsFound: 0, debtsCreated: 0 }),
    };
    mockVehicleGpsService = {
      evaluateSignalLostVehicles: jest.fn().mockResolvedValue([]),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SchedulerService,
        {
          provide: SupabaseService,
          useValue: {
            getClient: jest.fn(),
          },
        },
        { provide: RentalAgreementsService, useValue: mockRentalService },
        { provide: TrafficFineService, useValue: mockTrafficFineService },
        { provide: VehicleGpsService, useValue: mockVehicleGpsService },
      ],
    }).compile();

    service = module.get<SchedulerService>(SchedulerService);
    mockSupabaseService = module.get<SupabaseService>(SupabaseService);
  });

  afterEach(() => {
    service.onModuleDestroy();
  });

  const chainResolving = (result: any, calls: any[] = []) => {
    const chain: any = {};
    ['select', 'eq', 'neq', 'lt', 'lte', 'gte', 'in', 'not', 'update'].forEach((m) => {
      chain[m] = jest.fn((...args: any[]) => {
        calls.push([m, ...args]);
        return chain;
      });
    });
    chain.then = (ok: any, fail: any) => Promise.resolve(result).then(ok, fail);
    return chain;
  };

  it('TC-15 & BE2-18: Tự động quét và hủy đơn quá hạn 15 phút với lý do riêng DEPOSIT_EXPIRED', async () => {
    const expiredAgreements = [{ agreement_id: 'agr-expired-1' }, { agreement_id: 'agr-expired-2' }];

    mockSupabaseService.getClient.mockReturnValue({
      from: jest.fn().mockReturnValue({
        select: jest.fn().mockReturnValue({
          eq: jest.fn().mockReturnValue({
            lte: jest.fn().mockResolvedValue({ data: expiredAgreements, error: null }),
          }),
        }),
      }),
    });

    const canceledCount = await service.handleAutoCancelExpiredBookings();

    expect(canceledCount).toBe(2);
    expect(mockRentalService.cancelBooking).toHaveBeenCalledTimes(2);
    expect(mockRentalService.cancelBooking).toHaveBeenCalledWith(
      'agr-expired-1',
      expect.stringContaining('15-minute'),
      'DEPOSIT_EXPIRED',
    );
  });

  it('Không hủy đơn nào nếu không có đơn hết hạn', async () => {
    mockSupabaseService.getClient.mockReturnValue({
      from: jest.fn().mockReturnValue({
        select: jest.fn().mockReturnValue({
          eq: jest.fn().mockReturnValue({
            lte: jest.fn().mockResolvedValue({ data: [], error: null }),
          }),
        }),
      }),
    });

    const canceledCount = await service.handleAutoCancelExpiredBookings();
    expect(canceledCount).toBe(0);
    expect(mockRentalService.cancelBooking).not.toHaveBeenCalled();
  });

  describe('BE2-08, BE2-13 #5, BE2-17 & BE2-18: Cron jobs & Manager Alerts', () => {
    it('Gắn cảnh báo bảo dưỡng khi odometer - last_maintenance_odo >= 2000', async () => {
      mockSupabaseService.getClient.mockReturnValue({
        from: () =>
          chainResolving({
            data: [
              { license_plate: 'A', odometer: 12000, last_maintenance_odo: 10000, maintenance_interval_km: 2000 },
              { license_plate: 'B', odometer: 11999, last_maintenance_odo: 10000, maintenance_interval_km: 2000 },
              { license_plate: 'C', odometer: 2500, last_maintenance_odo: 0, maintenance_interval_km: null },
            ],
            error: null,
          }),
      });

      const flagged = await service.checkOdometerMaintenanceWarnings();

      expect(flagged.map((v) => v.license_plate)).toEqual(['A', 'C']);
    });

    it('Bật is_restricted cho khách có nợ UNPAID quá due_date', async () => {
      const customerCalls: any[] = [];
      mockSupabaseService.getClient.mockReturnValue({
        from: (table: string) =>
          table === 'receivable_debts'
            ? chainResolving({
                data: [
                  { debt_id: 'd-1', customer_id: 'c-1' },
                  { debt_id: 'd-2', customer_id: 'c-1' },
                  { debt_id: 'd-3', customer_id: 'c-2' },
                ],
                error: null,
              })
            : chainResolving({ error: null }, customerCalls),
      });

      const restricted = await service.checkOverdueDebtsAndRestrictCustomers();

      expect(restricted).toEqual(['c-1', 'c-2']);
      expect(customerCalls).toContainEqual(['update', expect.objectContaining({ is_restricted: true })]);
      expect(customerCalls).toContainEqual(['in', 'customer_id', ['c-1', 'c-2']]);
    });

    it('Job hằng ngày lỗi không làm dừng các job còn lại (try/catch an toàn)', async () => {
      jest.spyOn(service, 'checkInsuranceExpiryWarnings').mockRejectedValue(new Error('db down'));
      jest.spyOn(service, 'checkOdometerMaintenanceWarnings').mockResolvedValue([]);
      jest.spyOn(service, 'checkOverdueDebtsAndRestrictCustomers').mockResolvedValue([]);

      await expect(service.runDailyJobs()).resolves.toBeUndefined();
      expect(service.checkOverdueDebtsAndRestrictCustomers).toHaveBeenCalled();
      expect(mockTrafficFineService.scanAndSyncTrafficFines).toHaveBeenCalled();
    });

    it('[BE2-17] Tính đúng thời điểm chạy hằng ngày cố định 08:00 giờ Việt Nam (UTC+7)', () => {
      // 00:00 UTC = 07:00 VN -> còn đúng 1 tiếng tới 08:00 VN
      const beforeTarget = new Date('2026-12-23T00:00:00Z');
      expect(getVietnamDateKey(beforeTarget)).toBe('2026-12-23');
      expect(msUntilNextVietnamDailyRun(beforeTarget, 8, 0)).toBe(60 * 60 * 1000);

      // 02:00 UTC = 09:00 VN -> đã qua 08:00 VN -> chờ 23 tiếng tới 08:00 VN hôm sau
      const afterTarget = new Date('2026-12-23T02:00:00Z');
      expect(msUntilNextVietnamDailyRun(afterTarget, 8, 0)).toBe(23 * 60 * 60 * 1000);
    });

    it('[BE2-17] Chạy bù khi khởi động và chỉ chạy 1 lần mỗi ngày giờ Việt Nam', async () => {
      const runSpy = jest.spyOn(service, 'runDailyJobs').mockResolvedValue(undefined);

      const first = await service.runDailyJobsIfNeeded(new Date('2026-12-23T03:00:00Z')); // 10:00 VN ngày 23
      const secondSameDay = await service.runDailyJobsIfNeeded(new Date('2026-12-23T16:59:00Z')); // 23:59 VN ngày 23
      const nextVnDay = await service.runDailyJobsIfNeeded(new Date('2026-12-23T17:01:00Z')); // 00:01 VN ngày 24

      expect(first).toBe(true);
      expect(secondSameDay).toBe(false);
      expect(nextVnDay).toBe(true);
      expect(runSpy).toHaveBeenCalledTimes(2);
    });

    it('[BE2-17] Đăng ký timer 1m, 10m + hẹn giờ cố định giờ VN + chạy bù khởi động, dọn sạch khi destroy', () => {
      const setIntSpy = jest.spyOn(global, 'setInterval');
      const clearIntSpy = jest.spyOn(global, 'clearInterval');
      const setToSpy = jest.spyOn(global, 'setTimeout');
      const clearToSpy = jest.spyOn(global, 'clearTimeout');

      service.onModuleInit();
      const intervals = setIntSpy.mock.calls.slice(-2).map((c) => c[1]);
      const timeouts = setToSpy.mock.calls.slice(-2).map((c) => c[1]);
      service.onModuleDestroy();

      expect(intervals).toEqual([60 * 1000, 10 * 60 * 1000]);
      expect(timeouts[0]).toBeGreaterThan(0);
      expect(timeouts[0]).toBeLessThanOrEqual(24 * 60 * 60 * 1000);
      expect(timeouts[1]).toBe(0); // startup catch-up
      expect(clearIntSpy).toHaveBeenCalledTimes(2);
      expect(clearToSpy).toHaveBeenCalledTimes(2);

      setIntSpy.mockRestore();
      clearIntSpy.mockRestore();
      setToSpy.mockRestore();
      clearToSpy.mockRestore();
    });

    it('Nhóm 10 phút gọi evaluateOverdueAndIncidents, evaluateSignalLostVehicles và đóng VNPAY quá hạn', async () => {
      mockSupabaseService.getClient.mockReturnValue({
        from: () => chainResolving({ data: [], error: null }),
      });

      await service.runTenMinuteJobs();
      expect(mockRentalService.evaluateOverdueAndIncidents).toHaveBeenCalled();
      expect(mockVehicleGpsService.evaluateSignalLostVehicles).toHaveBeenCalled();
    });

    it('[BE2-13 #5] Chỉ đóng giao dịch VNPAY PENDING của đơn đã hủy SAU KHI link VNPAY hết hạn', async () => {
      const now = new Date('2026-12-23T10:30:00Z');
      const txUpdates: any[] = [];

      mockSupabaseService.getClient.mockReturnValue({
        from: () => ({
          select: () =>
            chainResolving({
              data: [
                {
                  transaction_id: 'tx-still-valid',
                  agreement_id: 'agr-cancelled-1',
                  expires_at: '2026-12-23T10:35:00Z', // chưa hết hạn link -> phải giữ PENDING
                  created_at: '2026-12-23T10:20:00Z',
                  agreement: { status: 'CANCELLED' },
                },
                {
                  transaction_id: 'tx-expired',
                  agreement_id: 'agr-cancelled-2',
                  expires_at: '2026-12-23T10:15:00Z', // đã quá hạn link > 2 phút -> đóng CANCELLED
                  created_at: '2026-12-23T10:00:00Z',
                  agreement: { status: 'CANCELLED' },
                },
                {
                  transaction_id: 'tx-legacy-expired',
                  agreement_id: 'agr-cancelled-3',
                  expires_at: null, // dòng cũ chưa có expires_at -> tính created_at + 15p
                  created_at: '2026-12-23T09:00:00Z',
                  agreement: { status: 'CANCELLED', booking_expires_at: null },
                },
              ],
              error: null,
            }),
          update: (payload: any) => {
            const filters: any[] = [];
            const chain: any = {
              eq: (col: string, val: any) => {
                filters.push([col, val]);
                return chain;
              },
              then: (ok: any, fail: any) => {
                txUpdates.push({ payload, filters });
                return Promise.resolve({ error: null }).then(ok, fail);
              },
            };
            return chain;
          },
        }),
      });

      const closed = await service.expireStalePendingVnPayTransactions(now);

      expect(closed).toBe(2);
      const closedIds = txUpdates.map(
        (u) => u.filters.find((f: any[]) => f[0] === 'transaction_id')?.[1],
      );
      expect(closedIds).toEqual(['tx-expired', 'tx-legacy-expired']);
      expect(closedIds).not.toContain('tx-still-valid');
      expect(txUpdates[0].payload.status).toBe('CANCELLED');
    });

    it('[BE2-18] GET /scheduler/alerts mở cho MANAGER và chỉ trả cảnh báo của đúng chi nhánh đó', async () => {
      const vehicleCalls: any[] = [];
      const refundCalls: any[] = [];

      mockSupabaseService.getClient.mockReturnValue({
        from: (table: string) => {
          if (table === 'vehicles') {
            return chainResolving(
              {
                data: [
                  {
                    vehicle_id: 'v-b1',
                    license_plate: '59A1-11111',
                    current_branch_id: 'br-1',
                    odometer: 12000,
                    last_maintenance_odo: 10000,
                    maintenance_interval_km: 2000,
                  },
                ],
                error: null,
              },
              vehicleCalls,
            );
          }
          if (table === 'rental_agreements') {
            return chainResolving({
              data: [
                { agreement_id: 'ag-b1', pickup_branch_id: 'br-1', return_branch_id: 'br-1' },
                { agreement_id: 'ag-b2', pickup_branch_id: 'br-2', return_branch_id: 'br-2' },
              ],
              error: null,
            });
          }
          if (table === 'receivable_debts') {
            return chainResolving({
              data: [
                { debt_id: 'd-b1', agreement: { pickup_branch_id: 'br-1', return_branch_id: 'br-1' } },
                { debt_id: 'd-b2', agreement: { pickup_branch_id: 'br-2', return_branch_id: 'br-2' } },
              ],
              error: null,
            });
          }
          return chainResolving(
            {
              data: [{ transaction_id: 'ref-b1', branch_id: 'br-1', transaction_type: 'REFUND', status: 'PENDING' }],
              error: null,
            },
            refundCalls,
          );
        },
      });

      const alerts = await service.getAlertsSummary({ role: 'MANAGER', branch_id: 'br-1' });

      expect(vehicleCalls).toContainEqual(['eq', 'current_branch_id', 'br-1']);
      expect(refundCalls).toContainEqual(['eq', 'branch_id', 'br-1']);
      expect(alerts.overdueAgreements.map((a) => a.agreement_id)).toEqual(['ag-b1']);
      expect(alerts.overdueDebts.map((d) => d.debt_id)).toEqual(['d-b1']);
      expect(alerts.pendingRefunds).toHaveLength(1);

      await expect(
        service.getAlertsSummary({ role: 'MANAGER', branch_id: 'br-1' }, 'br-2'),
      ).rejects.toThrow(ForbiddenException);
    });
  });
});
