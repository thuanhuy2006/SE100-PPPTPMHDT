import { Test, TestingModule } from '@nestjs/testing';
import { SchedulerService } from './scheduler.service';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { RentalAgreementsService } from '../../modules/rental-agreements/rental-agreements.service';
import { TrafficFineService } from '../../modules/debts/traffic-fine.service';
import { VehicleGpsService } from '../../modules/vehicles/vehicle-gps.service';

describe('SchedulerService (Cron Job 15m Expiration Sweep - TC-15)', () => {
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

  it('TC-15: Phải tự động quét và hủy các đơn quá hạn 15 phút chưa cọc', async () => {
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

  describe('BE2-08: Cron jobs', () => {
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

    it('Đăng ký 3 nhóm timer (1 phút / 10 phút / hằng ngày) và dọn sạch khi destroy', () => {
      const setSpy = jest.spyOn(global, 'setInterval');
      const clearSpy = jest.spyOn(global, 'clearInterval');

      service.onModuleInit();
      const intervals = setSpy.mock.calls.slice(-3).map((c) => c[1]);
      service.onModuleDestroy();

      expect(intervals).toEqual([60 * 1000, 10 * 60 * 1000, 24 * 60 * 60 * 1000]);
      expect(clearSpy).toHaveBeenCalledTimes(3);
      setSpy.mockRestore();
      clearSpy.mockRestore();
    });

    it('Nhóm 10 phút gọi cả evaluateOverdueAndIncidents và evaluateSignalLostVehicles (BE1-07)', async () => {
      await service.runTenMinuteJobs();
      expect(mockRentalService.evaluateOverdueAndIncidents).toHaveBeenCalled();
      expect(mockVehicleGpsService.evaluateSignalLostVehicles).toHaveBeenCalled();
    });
  });
});
