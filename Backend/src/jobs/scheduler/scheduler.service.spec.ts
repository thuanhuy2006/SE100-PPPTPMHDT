import { Test, TestingModule } from '@nestjs/testing';
import { ForbiddenException, InternalServerErrorException } from '@nestjs/common';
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
      handleNoShows: jest.fn().mockResolvedValue([]),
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

  describe('BE2-08, BE2-13 #5, BE2-17, BE2-18 & BE2-24: Cron jobs, VNPAY cleanup & Alerts', () => {
    it('[BE2-24] Cảnh báo bảo hiểm tính cả xe ĐÃ hết hạn (không giới hạn gte hôm nay) và loại xe DECOMMISSIONED', async () => {
      const calls: any[] = [];
      mockSupabaseService.getClient.mockReturnValue({
        from: () =>
          chainResolving(
            {
              data: [
                { vehicle_id: 'v-old', license_plate: '59A1-00001', insurance_expiry_date: '2026-01-01' },
                { vehicle_id: 'v-soon', license_plate: '59A1-00002', insurance_expiry_date: '2027-01-02' },
              ],
              error: null,
            },
            calls,
          ),
      });

      const list = await service.checkInsuranceExpiryWarnings();

      expect(list.map((v) => v.vehicle_id)).toEqual(['v-old', 'v-soon']);
      expect(calls).toContainEqual(['neq', 'status', 'DECOMMISSIONED']);
      expect(calls.some((c) => c[0] === 'gte' && c[1] === 'insurance_expiry_date')).toBe(false);
    });

    it('[BE2-24] Lỗi truy vấn DB trong getAlertsSummary báo lỗi 500 rõ ràng, không lặng lẽ trả rỗng', async () => {
      mockSupabaseService.getClient.mockReturnValue({
        from: (table: string) =>
          table === 'vehicles'
            ? chainResolving({ data: null, error: { message: 'connection refused' } })
            : chainResolving({ data: [], error: null }),
      });

      await expect(service.getAlertsSummary()).rejects.toBeInstanceOf(InternalServerErrorException);

      mockSupabaseService.getClient.mockReturnValue({
        from: (table: string) =>
          table === 'receivable_debts'
            ? chainResolving({ data: null, error: { message: 'permission denied' } })
            : chainResolving({ data: [], error: null }),
      });

      await expect(service.getAlertsSummary()).rejects.toBeInstanceOf(InternalServerErrorException);
    });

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
      const beforeTarget = new Date('2026-12-23T00:00:00Z');
      expect(getVietnamDateKey(beforeTarget)).toBe('2026-12-23');
      expect(msUntilNextVietnamDailyRun(beforeTarget, 8, 0)).toBe(60 * 60 * 1000);

      const afterTarget = new Date('2026-12-23T02:00:00Z');
      expect(msUntilNextVietnamDailyRun(afterTarget, 8, 0)).toBe(23 * 60 * 60 * 1000);
    });

    it('[BE2-17] Chạy bù khi khởi động và chỉ chạy 1 lần mỗi ngày giờ Việt Nam', async () => {
      const runSpy = jest.spyOn(service, 'runDailyJobs').mockResolvedValue(undefined);

      const first = await service.runDailyJobsIfNeeded(new Date('2026-12-23T03:00:00Z'));
      const secondSameDay = await service.runDailyJobsIfNeeded(new Date('2026-12-23T16:59:00Z'));
      const nextVnDay = await service.runDailyJobsIfNeeded(new Date('2026-12-23T17:01:00Z'));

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
      expect(timeouts[1]).toBe(0);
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
      expect(mockRentalService.handleNoShows).toHaveBeenCalled();
      expect(mockVehicleGpsService.evaluateSignalLostVehicles).toHaveBeenCalled();
    });

    it('[NV-06] quét quá hạn lỗi (ví dụ không đọc được cấu hình): các việc khác vẫn chạy', async () => {
      mockRentalService.evaluateOverdueAndIncidents.mockRejectedValue(new Error('mất kết nối'));
      mockSupabaseService.getClient.mockReturnValue({ from: () => chainResolving({ data: [], error: null }) });
      await service.runTenMinuteJobs();
      expect(mockRentalService.handleNoShows).toHaveBeenCalled();
    });

    it('[BE2-13 #5 & BE2-24] Đóng mọi giao dịch VNPAY PENDING sau khi link hết hạn (kể cả đơn còn CONFIRMED/CHECKED_OUT) nhưng giữ nguyên link chưa hết hạn', async () => {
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
                  transaction_type: 'DEPOSIT',
                  expires_at: '2026-12-23T10:35:00Z', // chưa hết hạn link -> giữ PENDING
                  created_at: '2026-12-23T10:20:00Z',
                  agreement: { status: 'CANCELLED' },
                },
                {
                  transaction_id: 'tx-expired-cancelled',
                  agreement_id: 'agr-cancelled-2',
                  transaction_type: 'DEPOSIT',
                  expires_at: '2026-12-23T10:15:00Z', // đã quá hạn -> đóng
                  created_at: '2026-12-23T10:00:00Z',
                  agreement: { status: 'CANCELLED' },
                },
                {
                  transaction_id: 'tx-abandoned-active',
                  agreement_id: 'agr-confirmed-1',
                  transaction_type: 'RENTAL_PAYMENT',
                  expires_at: '2026-12-23T10:10:00Z', // đơn vẫn CONFIRMED nhưng link VNPAY đã hết hạn -> phải đóng (BE2-24)
                  created_at: '2026-12-23T09:55:00Z',
                  agreement: { status: 'CONFIRMED' },
                },
                // [NV-03] Khoản hoàn qua VNPAY đang chờ quản lý, không phải link thanh toán bỏ dở
                {
                  transaction_id: 'tx-refund-waiting',
                  transaction_type: 'REFUND',
                  expires_at: null,
                  created_at: '2026-12-01T00:00:00Z',
                },
                {
                  transaction_id: 'tx-legacy-expired',
                  agreement_id: 'agr-cancelled-3',
                  transaction_type: 'DEPOSIT',
                  expires_at: null,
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

      expect(closed).toBe(3);
      const closedIds = txUpdates.map(
        (u) => u.filters.find((f: any[]) => f[0] === 'transaction_id')?.[1],
      );
      expect(closedIds).toEqual([
        'tx-expired-cancelled',
        'tx-abandoned-active',
        'tx-legacy-expired',
      ]);
      expect(closedIds).not.toContain('tx-still-valid');
      expect(txUpdates[0].payload.status).toBe('CANCELLED');
    });

    it('[NV-06] cảnh báo quá hạn trên trang chủ theo ân hạn của từng hợp đồng', async () => {
      jest.useFakeTimers({ now: new Date('2026-12-23T10:00:00Z') });
      try {
        const agreementCalls: any[] = [];
        const late = (agreement_id: string, expected_return_at: string, late_grace_hours: number) => ({
          agreement_id,
          expected_return_at,
          late_grace_hours,
        });
        const data = [
          late('trễ 3 giờ, ân hạn 2', '2026-12-23T07:00:00Z', 2),
          late('trễ 1 giờ, ân hạn 2', '2026-12-23T09:00:00Z', 2),
          late('trễ 3 giờ, ân hạn 5', '2026-12-23T07:00:00Z', 5),
          late('trễ 1 giờ, ân hạn 0', '2026-12-23T09:00:00Z', 0),
        ];
        mockSupabaseService.getClient.mockReturnValue({
          from: (table: string) =>
            table === 'rental_agreements'
              ? chainResolving({ data, error: null }, agreementCalls)
              : chainResolving({ data: [], error: null }),
        });
        const { overdueAgreements } = await service.getAlertsSummary({ role: 'ADMIN' });
        expect(overdueAgreements.map((ag) => ag.agreement_id)).toEqual(['trễ 3 giờ, ân hạn 2', 'trễ 1 giờ, ân hạn 0']);
        expect(agreementCalls).toContainEqual(['lt', 'expected_return_at', '2026-12-23T10:00:00.000Z']);
      } finally {
        jest.useRealTimers();
      }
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
                // [NV-01] Trạm nhận xe thực tế cũng thấy khoản nợ phát sinh ở trạm mình
                { debt_id: 'd-b1-return', branch_id: 'br-1', agreement: { pickup_branch_id: 'br-2', return_branch_id: 'br-2' } },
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
      expect(alerts.overdueDebts.map((d) => d.debt_id)).toEqual(['d-b1', 'd-b1-return']);
      expect(alerts.pendingRefunds).toHaveLength(1);

      await expect(
        service.getAlertsSummary({ role: 'MANAGER', branch_id: 'br-1' }, 'br-2'),
      ).rejects.toThrow(ForbiddenException);
    });
  });
});
