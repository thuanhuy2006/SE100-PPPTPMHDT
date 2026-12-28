import { Test, TestingModule } from '@nestjs/testing';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { VehiclesService } from './vehicles.service';
import { SupabaseService } from '../../core/supabase/supabase.service';

const mockVehicles = [
  {
    vehicle_id: 'v0000000-0000-0000-0000-000000000001',
    model_id: 'm0000000-0000-0000-0000-000000000001',
    current_branch_id: 'b0000000-0000-0000-0000-000000000001',
    license_plate: '59-B1 111.11',
    odometer: 12500,
    status: 'AVAILABLE',
  },
];

describe('VehiclesService (Physical Fleet Management)', () => {
  let service: VehiclesService;
  let mockSupabaseService: any;

  beforeEach(async () => {
    mockSupabaseService = {
      getClient: jest.fn().mockReturnValue({
        from: jest.fn().mockReturnValue({
          select: jest.fn().mockReturnValue({
            eq: jest.fn().mockReturnValue({
              single: jest.fn().mockResolvedValue({ data: mockVehicles[0], error: null }),
            }),
            order: jest.fn().mockResolvedValue({ data: mockVehicles, error: null }),
          }),
          insert: jest.fn().mockReturnValue({
            select: jest.fn().mockReturnValue({
              single: jest.fn().mockResolvedValue({
                data: {
                  vehicle_id: 'v-new',
                  license_plate: '59-S1 888.88',
                  status: 'AVAILABLE',
                },
                error: null,
              }),
            }),
          }),
          update: jest.fn().mockReturnValue({
            eq: jest.fn().mockReturnValue({
              eq: jest.fn().mockReturnThis(),
              select: jest.fn().mockReturnValue({
                single: jest.fn().mockResolvedValue({
                  data: {
                    vehicle_id: 'v-1',
                    odometer: 15000,
                    status: 'MAINTENANCE',
                  },
                  error: null,
                }),
              }),
            }),
          }),
        }),
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        VehiclesService,
        { provide: SupabaseService, useValue: mockSupabaseService },
      ],
    }).compile();

    service = module.get<VehiclesService>(VehiclesService);
  });

  describe('Fleet Operations', () => {
    it('Phải lấy được danh sách xe vật lý (findAll)', async () => {
      const vehicles = await service.findAll();
      expect(vehicles.length).toBeGreaterThan(0);
      expect(vehicles[0].license_plate).toBeDefined();
    });

    it('Phải tìm được thông tin xe theo ID (findOne)', async () => {
      const veh = await service.findOne(mockVehicles[0].vehicle_id);
      expect(veh.vehicle_id).toBe(mockVehicles[0].vehicle_id);
    });

    it('Ném lỗi NotFoundException khi không tìm thấy xe', async () => {
      mockSupabaseService.getClient.mockReturnValue({
        from: jest.fn().mockReturnValue({
          select: jest.fn().mockReturnValue({
            eq: jest.fn().mockReturnValue({
              single: jest.fn().mockResolvedValue({ data: null, error: 'Not found' }),
            }),
          }),
        }),
      });

      await expect(service.findOne('invalid-id')).rejects.toThrow(NotFoundException);
    });

    it('Phải đăng ký thêm xe mới vào đội xe (create)', async () => {
      const newVeh = await service.create({
        model_id: 'm-1',
        current_branch_id: 'b-1',
        license_plate: '59-S1 888.88',
        odometer: 0,
        status: 'AVAILABLE',
      });

      expect(newVeh.license_plate).toBe('59-S1 888.88');
      expect(newVeh.status).toBe('AVAILABLE');
    });

    it('Phải cập nhật được ODO và trạng thái xe (update)', async () => {
      const updated = await service.update('v-1', {
        odometer: 15000,
        status: 'MAINTENANCE',
      });

      expect(updated.odometer).toBe(15000);
      expect(updated.status).toBe('MAINTENANCE');
    });

    describe('Đưa xe đang bảo dưỡng về Sẵn sàng (update)', () => {
      const manager = { role: 'MANAGER', profile: { branch_id: 'b-1' } };
      const mockVehicleWithRecords = (openRecords: any[]) => {
        const vehicleUpdates: any[] = [];
        const recordFilters: any[] = [];
        mockSupabaseService.getClient.mockReturnValue({
          from: (table: string) => {
            const isVehicle = table === 'vehicles';
            const result = isVehicle
              ? { data: { vehicle_id: 'v-1', current_branch_id: 'b-1', odometer: 100, status: 'MAINTENANCE' }, error: null }
              : { data: openRecords, error: null };
            const chain: any = {
              select: () => chain,
              limit: () => chain,
              eq: (...args: any[]) => {
                if (!isVehicle) recordFilters.push(args);
                return chain;
              },
              update: (values: any) => {
                vehicleUpdates.push(values);
                return chain;
              },
              single: () => Promise.resolve(result),
              then: (ok: any, fail: any) => Promise.resolve(result).then(ok, fail),
            };
            return chain;
          },
        });
        return { vehicleUpdates, recordFilters };
      };

      it('Cho đổi khi xe không có phiếu gara đang mở (hư hỏng lúc trả, đổi xe do sự cố)', async () => {
        const { vehicleUpdates, recordFilters } = mockVehicleWithRecords([]);

        await service.update('v-1', { status: 'AVAILABLE' }, manager);

        expect(recordFilters).toEqual([
          ['vehicle_id', 'v-1'],
          ['status', 'IN_PROGRESS'],
        ]);
        expect(vehicleUpdates).toEqual([{ status: 'AVAILABLE' }]);
      });

      it('Từ chối khi xe còn phiếu gara chưa đóng', async () => {
        const { vehicleUpdates } = mockVehicleWithRecords([{ record_id: 'mnt-1' }]);

        await expect(service.update('v-1', { status: 'AVAILABLE' }, manager)).rejects.toThrow(
          ConflictException,
        );
        expect(vehicleUpdates).toEqual([]);
      });
    });

    it('Chuyển sang DECOMMISSIONED thay vì xóa cứng khi xe từng có phiếu bảo dưỡng hoặc lệnh điều chuyển (chưa có lịch sử thuê)', async () => {
      const makeChain = (res: any, calls: any[] = []) => {
        const c: any = {};
        ['select', 'update', 'delete', 'eq', 'limit'].forEach((m) => {
          c[m] = jest.fn((...args: any[]) => {
            calls.push([m, ...args]);
            return c;
          });
        });
        c.single = jest.fn(() => Promise.resolve(res));
        c.then = (ok: any, fail: any) => Promise.resolve(res).then(ok, fail);
        return c;
      };

      // Case 1: Only maintenance_records history exists
      const mntVehCalls: any[] = [];
      mockSupabaseService.getClient.mockReturnValue({
        from: (table: string) => {
          if (table === 'vehicles') {
            return makeChain(
              { data: { vehicle_id: 'v-mnt', current_branch_id: 'b-1', status: 'AVAILABLE' }, error: null },
              mntVehCalls,
            );
          }
          if (table === 'maintenance_records') {
            return makeChain({ data: [{ record_id: 'mnt-1' }], error: null });
          }
          return makeChain({ data: [], error: null });
        },
      });
      const mntRes = await service.remove('v-mnt');
      expect(mntRes.softDeleted).toBe(true);
      expect(mntRes.status).toBe('DECOMMISSIONED');
      expect(mntVehCalls.some((c) => c[0] === 'update' && c[1].status === 'DECOMMISSIONED')).toBe(true);
      expect(mntVehCalls.some((c) => c[0] === 'delete')).toBe(false);

      // Case 2: Only transfer_order_items history exists
      const trVehCalls: any[] = [];
      mockSupabaseService.getClient.mockReturnValue({
        from: (table: string) => {
          if (table === 'vehicles') {
            return makeChain(
              { data: { vehicle_id: 'v-tr', current_branch_id: 'b-1', status: 'AVAILABLE' }, error: null },
              trVehCalls,
            );
          }
          if (table === 'transfer_order_items') {
            return makeChain({ data: [{ transfer_item_id: 'ti-1' }], error: null });
          }
          return makeChain({ data: [], error: null });
        },
      });
      const trRes = await service.remove('v-tr');
      expect(trRes.softDeleted).toBe(true);
      expect(trRes.status).toBe('DECOMMISSIONED');
      expect(trVehCalls.some((c) => c[0] === 'delete')).toBe(false);

      // Case 3: No history anywhere -> hard delete succeeds
      const cleanVehCalls: any[] = [];
      mockSupabaseService.getClient.mockReturnValue({
        from: (table: string) => {
          if (table === 'vehicles') {
            return makeChain(
              { data: { vehicle_id: 'v-clean', current_branch_id: 'b-1', status: 'AVAILABLE' }, error: null },
              cleanVehCalls,
            );
          }
          return makeChain({ data: [], error: null });
        },
      });
      const hardRes = await service.remove('v-clean');
      expect(hardRes.softDeleted).toBe(false);
      expect(cleanVehCalls.some((c) => c[0] === 'delete')).toBe(true);
    });
  });
});
