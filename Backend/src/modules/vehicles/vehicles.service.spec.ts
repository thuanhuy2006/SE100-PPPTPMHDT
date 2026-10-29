import { Test, TestingModule } from '@nestjs/testing';
import { NotFoundException } from '@nestjs/common';
import { VehiclesService, SEED_VEHICLES } from './vehicles.service';
import { SupabaseService } from '../../core/supabase/supabase.service';

describe('VehiclesService (Physical Fleet Management)', () => {
  let service: VehiclesService;
  let mockSupabaseService: any;

  beforeEach(async () => {
    mockSupabaseService = {
      getClient: jest.fn().mockReturnValue({
        from: jest.fn().mockReturnValue({
          select: jest.fn().mockReturnValue({
            eq: jest.fn().mockReturnValue({
              single: jest.fn().mockResolvedValue({ data: SEED_VEHICLES[0], error: null }),
            }),
          }),
          insert: jest.fn().mockResolvedValue({ error: null }),
          update: jest.fn().mockReturnValue({
            eq: jest.fn().mockResolvedValue({ error: null }),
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
      const veh = await service.findOne(SEED_VEHICLES[0].vehicle_id);
      expect(veh.vehicle_id).toBe(SEED_VEHICLES[0].vehicle_id);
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
