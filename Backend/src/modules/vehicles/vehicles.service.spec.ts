import { Test, TestingModule } from '@nestjs/testing';
import { NotFoundException } from '@nestjs/common';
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
  });
});
